// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {MessageHashUtils} from "@openzeppelin/contracts/utils/cryptography/MessageHashUtils.sol";
import {JauntFactory} from "../contracts/JauntFactory.sol";
import {LinkBook} from "../contracts/LinkBook.sol";
import {MockERC20} from "./mocks/MockERC20.sol";
import {FalseToken} from "./mocks/FalseToken.sol";
import {ReentrantPayToken} from "./mocks/ReentrantPayToken.sol";

contract LinkBookTest is Test {
    LinkBook book;
    JauntFactory factory;
    MockERC20 usd;
    address merchant = makeAddr("merchant");
    address payer = makeAddr("payer");
    address executor = makeAddr("executor");
    uint256 receiptPk = 0xC0FFEE;
    address receiptKey;

    uint256 constant PRICE = 25e18;
    uint256 constant TIP = 0.02e18;

    function setUp() public {
        vm.warp(1_766_000_000);
        book = new LinkBook();
        factory = new JauntFactory();
        usd = new MockERC20();
        receiptKey = vm.addr(receiptPk);
        usd.mint(payer, 100e18);
        vm.prank(payer);
        usd.approve(address(book), type(uint256).max);
    }

    function _terms() internal view returns (LinkBook.Terms memory) {
        return LinkBook.Terms(address(usd), merchant, PRICE, uint64(block.timestamp + 3 days), keccak256("order-42"));
    }

    function _prove(uint256 id, bytes32 challenge, uint256 pk) internal view returns (bytes memory) {
        bytes32 digest = MessageHashUtils.toEthSignedMessageHash(
            keccak256(abi.encode("JAUNT_RECEIPT_V1", block.chainid, address(book), id, challenge))
        );
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(pk, digest);
        return abi.encodePacked(r, s, v);
    }

    function _action(LinkBook.Terms memory t, address key) internal view returns (JauntFactory.Action memory) {
        bytes32 receipt = book.receiptFor(book.idOf(t), key);
        return JauntFactory.Action({
            token: t.token,
            amount: t.amount,
            maxTip: TIP,
            target: address(book),
            data: abi.encodeCall(LinkBook.pay, (t, receipt)),
            ref: receipt,
            fallbackTo: t.payee,
            expiry: t.expiry + 90 days
        });
    }

    function test_linkInvoicePaidWithNoEarlierTransaction() public {
        LinkBook.Terms memory t = _terms();
        uint256 id = book.idOf(t);
        assertEq(book.receiptOf(id), 0);
        bytes32 receipt = book.receiptFor(id, receiptKey);
        vm.expectEmit(true, true, false, true, address(book));
        emit LinkBook.InvoicePaid(id, merchant, address(usd), PRICE, t.expiry, t.memo, receipt);
        vm.prank(payer);
        assertEq(book.pay(t, receipt), id);
        assertEq(book.receiptOf(id), receipt);
        assertEq(book.paidCount(), 1);
        assertEq(usd.balanceOf(merchant), PRICE);
        assertEq(usd.balanceOf(address(book)), 0);
    }

    function test_linkInvoicePaidOnce() public {
        LinkBook.Terms memory t = _terms();
        vm.startPrank(payer);
        book.pay(t, bytes32(uint256(1)));
        vm.expectRevert(abi.encodeWithSelector(LinkBook.AlreadyPaid.selector, book.idOf(t)));
        book.pay(t, bytes32(uint256(2)));
        vm.stopPrank();
        assertEq(usd.balanceOf(merchant), PRICE, "paid exactly once");
        assertEq(book.receiptOf(book.idOf(t)), bytes32(uint256(1)), "first receipt stands");
    }

    /// Changing any one term gives a different invoice, so a changed link can never settle the real one.
    function test_everyTermIsInTheId() public {
        LinkBook.Terms memory t = _terms();
        uint256 id = book.idOf(t);
        LinkBook.Terms memory u = _terms();
        u.token = address(1);
        assertTrue(book.idOf(u) != id);
        u = _terms();
        u.payee = payer;
        assertTrue(book.idOf(u) != id);
        u = _terms();
        u.amount++;
        assertTrue(book.idOf(u) != id);
        u = _terms();
        u.expiry++;
        assertTrue(book.idOf(u) != id);
        u = _terms();
        u.memo = 0;
        assertTrue(book.idOf(u) != id);
        assertTrue(new LinkBook().idOf(t) != id, "bound to this contract");
        vm.chainId(97);
        assertTrue(book.idOf(t) != id, "bound to this chain");
    }

    function test_linkInvoiceRejectsBadInput() public {
        LinkBook.Terms memory t = _terms();
        vm.startPrank(payer);
        vm.expectRevert(LinkBook.EmptyReceipt.selector);
        book.pay(t, 0);
        t.amount = 0;
        vm.expectRevert(LinkBook.ZeroAmount.selector);
        book.pay(t, bytes32(uint256(1)));
        t = _terms();
        t.payee = address(0);
        vm.expectRevert(LinkBook.ZeroPayee.selector);
        book.pay(t, bytes32(uint256(1)));
        t = _terms();
        vm.warp(t.expiry);
        book.pay(t, bytes32(uint256(1))); // the last second still works
        t.memo = keccak256("other");
        vm.warp(t.expiry + 1);
        uint256 id = book.idOf(t);
        vm.expectRevert(abi.encodeWithSelector(LinkBook.InvoiceExpired.selector, id));
        book.pay(t, bytes32(uint256(1)));
        vm.stopPrank();
    }

    function test_failedTransferLeavesItUnpaid() public {
        LinkBook.Terms memory t = _terms();
        vm.prank(makeAddr("broke"));
        vm.expectRevert();
        book.pay(t, bytes32(uint256(1)));
        t.token = address(new FalseToken());
        vm.prank(payer);
        vm.expectRevert();
        book.pay(t, bytes32(uint256(1)));
        assertEq(book.receiptOf(book.idOf(t)), 0);
        assertEq(book.paidCount(), 0);
    }

    function test_reentrantTokenCannotPayTwice() public {
        ReentrantPayToken bad = new ReentrantPayToken(book);
        LinkBook.Terms memory t = _terms();
        t.token = address(bad);
        bad.arm(t);
        book.pay(t, bytes32(uint256(1)));
        assertTrue(bad.tried());
        assertFalse(bad.gotIn(), "second pay inside the first must fail");
        assertEq(book.paidCount(), 1);
    }

    function test_linkReceiptProof() public {
        LinkBook.Terms memory t = _terms();
        uint256 id = book.idOf(t);
        bytes32 ch = keccak256("prove-it");
        assertFalse(book.verifyReceipt(id, ch, _prove(id, ch, receiptPk)), "unpaid");
        bytes32 receipt = book.receiptFor(id, receiptKey);
        vm.prank(payer);
        book.pay(t, receipt);
        assertTrue(book.verifyReceipt(id, ch, _prove(id, ch, receiptPk)));
        assertFalse(book.verifyReceipt(id, ch, _prove(id, ch, 0xBAD)));
        assertFalse(book.verifyReceipt(id, keccak256("other"), _prove(id, ch, receiptPk)), "bound to challenge");
        assertFalse(book.verifyReceipt(id, ch, hex"1234"), "malformed sig");
    }

    /// The deployed factory runs a link invoice as it is: fund the vault, execute, merchant paid, tip kept.
    function test_factoryPaysLinkInvoice() public {
        LinkBook.Terms memory t = _terms();
        JauntFactory.Action memory a = _action(t, receiptKey);
        address vault = factory.predict(a, receiptKey);
        usd.mint(vault, PRICE + TIP);
        uint256 g = gasleft();
        vm.prank(executor);
        factory.execute(a, receiptKey);
        emit log_named_uint("gas: new address, record and pay a link invoice", g - gasleft());
        assertEq(usd.balanceOf(merchant), PRICE);
        assertEq(usd.balanceOf(executor), TIP);
        assertEq(usd.balanceOf(vault), 0);
        assertEq(book.receiptOf(book.idOf(t)), a.ref);
        assertEq(usd.allowance(vault, address(book)), 0);
    }

    function test_secondPayerOfLinkInvoiceKeepsTheirMoney() public {
        LinkBook.Terms memory t = _terms();
        JauntFactory.Action memory a = _action(t, receiptKey);
        usd.mint(factory.predict(a, receiptKey), PRICE + TIP);
        factory.execute(a, receiptKey);

        address key2 = vm.addr(0xA11CE);
        JauntFactory.Action memory b = _action(t, key2);
        address vault = factory.predict(b, key2);
        usd.mint(vault, PRICE + TIP);
        vm.expectRevert();
        factory.execute(b, key2);
        assertEq(usd.balanceOf(vault), PRICE + TIP, "still there");

        address home = makeAddr("home");
        JauntFactory.Action memory next = JauntFactory.Action({
            token: address(usd),
            amount: PRICE,
            maxTip: TIP,
            target: address(usd),
            data: abi.encodeCall(usd.transfer, (home, PRICE)),
            ref: 0,
            fallbackTo: home,
            expiry: uint64(block.timestamp + 1 hours)
        });
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(0xA11CE, factory.reclaimDigest(vault, 0, factory.hashAction(next)));
        factory.reclaim(b, key2, next, abi.encodePacked(r, s, v));
        assertEq(usd.balanceOf(home), PRICE);
        assertEq(usd.balanceOf(merchant), PRICE, "merchant paid once");
    }

    function testFuzz_linkInvoicePaysExactly(address payee, uint256 amount, uint64 life, bytes32 memo, bytes32 receipt) public {
        vm.assume(payee != address(0) && payee != payer && payee != address(book) && receipt != 0);
        amount = bound(amount, 1, 100e18);
        life = uint64(bound(life, 0, 3650 days));
        LinkBook.Terms memory t = LinkBook.Terms(address(usd), payee, amount, uint64(block.timestamp) + life, memo);
        uint256 before = usd.balanceOf(payee);
        vm.prank(payer);
        uint256 id = book.pay(t, receipt);
        assertEq(usd.balanceOf(payee) - before, amount);
        assertEq(book.receiptOf(id), receipt);
    }
}
