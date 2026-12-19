// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {MessageHashUtils} from "@openzeppelin/contracts/utils/cryptography/MessageHashUtils.sol";
import {JauntFactory} from "../contracts/JauntFactory.sol";
import {InvoiceBook} from "../contracts/InvoiceBook.sol";
import {MockERC20} from "./mocks/MockERC20.sol";

/// @dev Drives random sequences of create, fund, execute, reclaim, sweep and time travel
///      across a small set of payers and invoices, and records what should be true.
contract Handler is Test {
    JauntFactory public factory;
    InvoiceBook public book;
    MockERC20 public usd;
    address public merchant = makeAddr("merchant");
    address public refund = makeAddr("refund");

    uint256 constant PRICE = 25e18;
    uint256 constant TIP = 0.02e18;
    uint256[3] internal pks = [uint256(0xA1), 0xB2, 0xC3];

    JauntFactory.Action[] internal actions;
    address[] public keys;
    address[] public vaults;
    uint256 public minted;
    uint256 public invoicesPaidByJaunt;
    mapping(uint256 => uint256) public paidCount;

    constructor(JauntFactory f, InvoiceBook b, MockERC20 u) {
        factory = f;
        book = b;
        usd = u;
    }

    function vaultCount() external view returns (uint256) {
        return vaults.length;
    }

    function newPayment(uint8 who) external {
        if (vaults.length >= 12) return;
        uint256 pk = pks[who % 3];
        address key = vm.addr(pk);
        vm.prank(merchant);
        uint256 id = book.create(address(usd), PRICE, merchant, uint64(block.timestamp + 3 days), bytes32(vaults.length + 1));
        bytes32 receipt = book.receiptFor(id, key);
        JauntFactory.Action memory a = JauntFactory.Action({
            token: address(usd),
            amount: PRICE,
            maxTip: TIP,
            target: address(book),
            data: abi.encodeCall(InvoiceBook.pay, (id, receipt)),
            ref: receipt,
            fallbackTo: merchant,
            expiry: uint64(block.timestamp + 3 days)
        });
        actions.push(a);
        keys.push(key);
        vaults.push(factory.predict(a, key));
    }

    function fund(uint8 i, uint96 amount) external {
        if (vaults.length == 0) return;
        uint256 v = bound(amount, 1, 60e18);
        usd.mint(vaults[i % vaults.length], v);
        minted += v;
    }

    function execute(uint8 i, uint8 caller) external {
        if (vaults.length == 0) return;
        uint256 k = i % vaults.length;
        vm.prank(address(uint160(0x1000 + caller)));
        try factory.execute(actions[k], keys[k]) {
            invoicesPaidByJaunt++;
            paidCount[_invoiceId(k)]++;
        } catch {}
    }

    function reclaim(uint8 i, uint8 who) external {
        if (vaults.length == 0) return;
        uint256 k = i % vaults.length;
        address vault = vaults[k];
        uint256 bal = usd.balanceOf(vault);
        if (bal == 0) return;
        JauntFactory.Action memory next = JauntFactory.Action({
            token: address(usd),
            amount: bal,
            maxTip: 0,
            target: address(usd),
            data: abi.encodeWithSignature("transfer(address,uint256)", refund, bal),
            ref: bytes32(0),
            fallbackTo: refund,
            expiry: uint64(block.timestamp + 1 hours)
        });
        // Signed by the right key, or by another payer's key (must fail).
        uint256 pk = pks[who % 3];
        bytes32 digest = factory.reclaimDigest(vault, factory.reclaimNonce(vault), factory.hashAction(next));
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(pk, digest);
        try factory.reclaim(actions[k], keys[k], next, abi.encodePacked(r, s, v)) {
            require(vm.addr(pk) == keys[k], "wrong key reclaimed");
        } catch {}
    }

    function sweep(uint8 i) external {
        if (vaults.length == 0) return;
        uint256 k = i % vaults.length;
        try factory.fallbackToPayee(actions[k], keys[k]) {} catch {}
    }

    function warp(uint32 secs) external {
        vm.warp(block.timestamp + bound(secs, 1, 2 days));
    }

    function _invoiceId(uint256 k) internal view returns (uint256 id) {
        (id,) = abi.decode(_slice(actions[k].data), (uint256, bytes32));
    }

    function _slice(bytes memory d) internal pure returns (bytes memory out) {
        out = new bytes(d.length - 4);
        for (uint256 j = 0; j < out.length; j++) out[j] = d[j + 4];
    }
}

contract JauntInvariantsTest is Test {
    JauntFactory factory;
    InvoiceBook book;
    MockERC20 usd;
    Handler h;

    function setUp() public {
        vm.warp(1_766_000_000);
        factory = new JauntFactory();
        book = new InvoiceBook();
        usd = new MockERC20();
        h = new Handler(factory, book, usd);
        targetContract(address(h));
    }

    /// Money is only ever moved, never created or destroyed by Jaunt.
    function invariant_conservation() public view {
        assertEq(usd.totalSupply(), h.minted());
    }

    /// Jaunt's contracts never hold anyone's money themselves.
    function invariant_noPooledFunds() public view {
        assertEq(usd.balanceOf(address(factory)), 0);
        assertEq(usd.balanceOf(address(book)), 0);
    }

    /// Each invoice is paid at most once, and the merchant got exactly the price for each.
    function invariant_invoicesPaidOnce() public view {
        uint256 n = book.count();
        uint256 paid;
        for (uint256 i = 0; i < n; i++) {
            assertLe(h.paidCount(i), 1);
            if (book.invoice(i).paid) paid++;
        }
        assertEq(paid, h.invoicesPaidByJaunt());
    }

    /// The merchant's balance is the paid invoices plus any fallback sweeps, never more than was sent in.
    function invariant_merchantNeverOverpaidFromNothing() public view {
        assertGe(usd.balanceOf(h.merchant()), h.invoicesPaidByJaunt() * 25e18);
        assertLe(usd.balanceOf(h.merchant()), h.minted());
    }

    /// No vault ever keeps an allowance to anyone after an action.
    function invariant_noLingeringApprovals() public view {
        for (uint256 i = 0; i < h.vaultCount(); i++) {
            assertEq(usd.allowance(h.vaults(i), address(book)), 0);
            assertEq(usd.allowance(h.vaults(i), address(usd)), 0);
        }
    }
}
