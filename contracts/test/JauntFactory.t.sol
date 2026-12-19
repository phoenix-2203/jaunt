// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {MessageHashUtils} from "@openzeppelin/contracts/utils/cryptography/MessageHashUtils.sol";
import {JauntFactory} from "../contracts/JauntFactory.sol";
import {JauntVault} from "../contracts/JauntVault.sol";
import {InvoiceBook} from "../contracts/InvoiceBook.sol";
import {MockERC20} from "./mocks/MockERC20.sol";
import {NoReturnToken} from "./mocks/NoReturnToken.sol";
import {FalseToken} from "./mocks/FalseToken.sol";
import {StingyTarget, RecordingTarget, ReentrantTarget} from "./mocks/Targets.sol";

contract JauntFactoryTest is Test {
    JauntFactory factory;
    InvoiceBook book;
    MockERC20 usd;

    uint256 keyPk = 0xA11CE;
    address key;
    address merchant = makeAddr("merchant");
    address executor = makeAddr("executor");
    address stranger = makeAddr("stranger");

    uint256 constant PRICE = 25e18;
    uint256 constant TIP = 0.01e18;

    function setUp() public {
        vm.warp(1_766_000_000);
        factory = new JauntFactory();
        book = new InvoiceBook();
        usd = new MockERC20();
        key = vm.addr(keyPk);
    }

    // ------------------------------------------------------------ helpers

    function _invoice() internal returns (uint256 id) {
        vm.prank(merchant);
        id = book.create(address(usd), PRICE, merchant, uint64(block.timestamp + 3 days), keccak256("order-42"));
    }

    function _payInvoiceAction(uint256 id) internal view returns (JauntFactory.Action memory a) {
        bytes32 receipt = book.receiptFor(id, key);
        a = JauntFactory.Action({
            token: address(usd),
            amount: PRICE,
            maxTip: TIP,
            target: address(book),
            data: abi.encodeCall(InvoiceBook.pay, (id, receipt)),
            ref: receipt,
            fallbackTo: merchant,
            expiry: uint64(block.timestamp + 90 days)
        });
    }

    function _transferAction(address to, uint256 amount, bytes32 ref) internal view returns (JauntFactory.Action memory) {
        return JauntFactory.Action({
            token: address(usd),
            amount: amount,
            maxTip: TIP,
            target: address(usd),
            data: abi.encodeCall(IERC20.transfer, (to, amount)),
            ref: ref,
            fallbackTo: to,
            expiry: uint64(block.timestamp + 90 days)
        });
    }

    function _sign(address vault, uint256 nonce, JauntFactory.Action memory next, uint256 pk)
        internal
        view
        returns (bytes memory)
    {
        bytes32 digest = factory.reclaimDigest(vault, nonce, factory.hashAction(next));
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(pk, digest);
        return abi.encodePacked(r, s, v);
    }

    // ------------------------------------------------------------ execute

    function test_executeMakesOnlyCommittedCall() public {
        uint256 id = _invoice();
        JauntFactory.Action memory a = _payInvoiceAction(id);
        address vault = factory.predict(a, key);
        usd.mint(vault, PRICE + TIP);

        vm.prank(executor);
        uint256 tip = factory.execute(a, key);

        assertEq(tip, TIP);
        assertEq(usd.balanceOf(merchant), PRICE);
        assertEq(usd.balanceOf(executor), TIP);
        assertEq(usd.balanceOf(vault), 0);
        assertTrue(book.invoice(id).paid);
        assertTrue(factory.closed(vault));
    }

    function test_paymentReferenceEmitted() public {
        bytes32 ref = keccak256("rent-december");
        JauntFactory.Action memory a = _transferAction(merchant, PRICE, ref);
        address vault = factory.predict(a, key);
        usd.mint(vault, PRICE);

        vm.expectEmit(true, true, true, true, address(factory));
        emit JauntFactory.Executed(vault, factory.hashAction(a), address(usd), ref, PRICE, 0, executor);
        vm.prank(executor);
        factory.execute(a, key);
        assertEq(usd.balanceOf(merchant), PRICE);
    }

    function test_surplusGoesToCallerUpToMaxTip() public {
        uint256 id = _invoice();
        JauntFactory.Action memory a = _payInvoiceAction(id);
        address vault = factory.predict(a, key);
        usd.mint(vault, PRICE + 5e18);

        vm.prank(executor);
        factory.execute(a, key);

        assertEq(usd.balanceOf(executor), TIP);
        assertEq(usd.balanceOf(vault), 5e18 - TIP, "excess beyond maxTip stays for the payer");
    }

    function test_underfundedReverts() public {
        uint256 id = _invoice();
        JauntFactory.Action memory a = _payInvoiceAction(id);
        address vault = factory.predict(a, key);
        usd.mint(vault, PRICE - 1);

        vm.expectRevert(abi.encodeWithSelector(JauntFactory.Underfunded.selector, PRICE - 1, PRICE));
        factory.execute(a, key);
        assertEq(vault.code.length, 0, "failed execution deploys nothing");
    }

    function test_secondExecuteReverts() public {
        uint256 id = _invoice();
        JauntFactory.Action memory a = _payInvoiceAction(id);
        usd.mint(factory.predict(a, key), PRICE * 2);

        factory.execute(a, key);
        vm.expectRevert(JauntFactory.AlreadyClosed.selector);
        factory.execute(a, key);
    }

    function test_executeAfterExpiryReverts() public {
        JauntFactory.Action memory a = _transferAction(merchant, PRICE, bytes32(0));
        usd.mint(factory.predict(a, key), PRICE);
        vm.warp(a.expiry + 1);
        vm.expectRevert(abi.encodeWithSelector(JauntFactory.Expired.selector, a.expiry));
        factory.execute(a, key);
    }

    function test_revertedActionKeepsFunds() public {
        uint256 id = _invoice();
        JauntFactory.Action memory a = _payInvoiceAction(id);
        address vault = factory.predict(a, key);
        usd.mint(vault, PRICE);

        vm.warp(block.timestamp + 4 days); // invoice expired, action still valid
        vm.expectRevert();
        factory.execute(a, key);
        assertEq(usd.balanceOf(vault), PRICE);
        assertFalse(factory.closed(vault));
    }

    function test_spendMismatchReverts() public {
        StingyTarget stingy = new StingyTarget();
        JauntFactory.Action memory a = JauntFactory.Action({
            token: address(usd),
            amount: PRICE,
            maxTip: 0,
            target: address(stingy),
            data: abi.encodeCall(StingyTarget.pull, (address(usd), PRICE)),
            ref: bytes32(0),
            fallbackTo: merchant,
            expiry: uint64(block.timestamp + 1 days)
        });
        usd.mint(factory.predict(a, key), PRICE);
        vm.expectRevert(abi.encodeWithSelector(JauntFactory.SpendMismatch.selector, PRICE / 2, PRICE));
        factory.execute(a, key);
    }

    function test_zeroAmountReverts() public {
        JauntFactory.Action memory a = _transferAction(merchant, 0, bytes32(0));
        vm.expectRevert(JauntFactory.ZeroAmount.selector);
        factory.execute(a, key);
    }

    function test_nonContractTokenReverts() public {
        JauntFactory.Action memory a = _transferAction(merchant, PRICE, bytes32(0));
        a.token = makeAddr("not-a-token");
        vm.expectRevert(abi.encodeWithSelector(JauntFactory.NotAContract.selector, a.token));
        factory.execute(a, key);
    }

    function test_noReturnTokenWorks() public {
        NoReturnToken nrt = new NoReturnToken();
        RecordingTarget target = new RecordingTarget();
        JauntFactory.Action memory a = JauntFactory.Action({
            token: address(nrt),
            amount: PRICE,
            maxTip: TIP,
            target: address(target),
            data: abi.encodeCall(RecordingTarget.pull, (address(nrt), PRICE, "tag")),
            ref: bytes32(0),
            fallbackTo: merchant,
            expiry: uint64(block.timestamp + 1 days)
        });
        address vault = factory.predict(a, key);
        nrt.mint(vault, PRICE + TIP);

        vm.prank(executor);
        factory.execute(a, key);
        assertEq(nrt.balanceOf(address(target)), PRICE);
        assertEq(nrt.balanceOf(executor), TIP);
        assertEq(target.calls(), 1);
    }

    function test_frontRunnerOnlyGetsTip() public {
        uint256 id = _invoice();
        JauntFactory.Action memory a = _payInvoiceAction(id);
        usd.mint(factory.predict(a, key), PRICE + TIP);

        vm.prank(stranger);
        factory.execute(a, key);
        assertEq(usd.balanceOf(stranger), TIP);
        assertEq(usd.balanceOf(merchant), PRICE, "the committed payee is paid whoever executes");
    }

    function test_reentrancyBlocked() public {
        ReentrantTarget evil = new ReentrantTarget();
        JauntFactory.Action memory inner = _transferAction(stranger, 1e18, bytes32(0));
        evil.arm(address(factory), abi.encodeCall(JauntFactory.execute, (inner, key)));
        usd.mint(factory.predict(inner, key), 1e18);

        JauntFactory.Action memory a = JauntFactory.Action({
            token: address(usd),
            amount: PRICE,
            maxTip: 0,
            target: address(evil),
            data: abi.encodeCall(ReentrantTarget.poke, ()),
            ref: bytes32(0),
            fallbackTo: merchant,
            expiry: uint64(block.timestamp + 1 days)
        });
        usd.mint(factory.predict(a, key), PRICE);
        vm.expectRevert();
        factory.execute(a, key);
    }

    function test_vaultOnlyObeysFactory() public {
        JauntFactory.Action memory a = _transferAction(merchant, PRICE, bytes32(0));
        address vault = factory.predict(a, key);
        usd.mint(vault, PRICE);
        factory.execute(a, key); // deploys it

        vm.prank(stranger);
        vm.expectRevert(JauntVault.NotFactory.selector);
        JauntVault(vault).exec(address(usd), abi.encodeCall(IERC20.transfer, (stranger, 1)));
    }

    function test_noOwner() public {
        (bool ok,) = address(factory).call(abi.encodeWithSignature("owner()"));
        assertFalse(ok, "factory exposes no owner");
        (ok,) = address(factory).call(abi.encodeWithSignature("transferOwnership(address)", stranger));
        assertFalse(ok);
    }

    // ------------------------------------------------------------ reclaim

    function test_reclaimRedirectsFunds() public {
        uint256 id = _invoice();
        JauntFactory.Action memory a = _payInvoiceAction(id);
        address vault = factory.predict(a, key);
        usd.mint(vault, PRICE + TIP);
        vm.warp(block.timestamp + 4 days); // invoice expired

        address payerRefund = makeAddr("one-click-deposit-address");
        JauntFactory.Action memory next = _transferAction(payerRefund, PRICE, bytes32(0));
        bytes memory sig = _sign(vault, 0, next, keyPk);

        vm.prank(executor);
        factory.reclaim(a, key, next, sig);
        assertEq(usd.balanceOf(payerRefund), PRICE);
        assertEq(usd.balanceOf(executor), TIP);
        assertTrue(factory.closed(vault));
    }

    function test_reclaimWrongSigReverts() public {
        JauntFactory.Action memory a = _transferAction(merchant, PRICE, bytes32(0));
        address vault = factory.predict(a, key);
        usd.mint(vault, PRICE);
        JauntFactory.Action memory next = _transferAction(stranger, PRICE, bytes32(0));
        bytes memory sig = _sign(vault, 0, next, 0xBAD);

        vm.expectRevert(JauntFactory.BadReclaimSig.selector);
        factory.reclaim(a, key, next, sig);
    }

    function test_reclaimSigNotReplayable() public {
        JauntFactory.Action memory a = _transferAction(merchant, PRICE, bytes32(0));
        address vault = factory.predict(a, key);
        usd.mint(vault, PRICE * 2);
        JauntFactory.Action memory next = _transferAction(makeAddr("payer"), PRICE, bytes32(0));
        bytes memory sig = _sign(vault, 0, next, keyPk);

        factory.reclaim(a, key, next, sig);
        vm.expectRevert(JauntFactory.BadReclaimSig.selector);
        factory.reclaim(a, key, next, sig);
    }

    function test_reclaimSigBoundToVault() public {
        JauntFactory.Action memory a1 = _transferAction(merchant, PRICE, "one");
        JauntFactory.Action memory a2 = _transferAction(merchant, PRICE, "two");
        address v1 = factory.predict(a1, key);
        usd.mint(v1, PRICE);
        usd.mint(factory.predict(a2, key), PRICE);
        JauntFactory.Action memory next = _transferAction(stranger, PRICE, bytes32(0));
        bytes memory sigForV1 = _sign(v1, 0, next, keyPk);

        vm.expectRevert(JauntFactory.BadReclaimSig.selector);
        factory.reclaim(a2, key, next, sigForV1);
    }

    function test_reclaimBlocksLaterExecute() public {
        JauntFactory.Action memory a = _transferAction(merchant, PRICE, bytes32(0));
        address vault = factory.predict(a, key);
        usd.mint(vault, PRICE * 2);
        JauntFactory.Action memory next = _transferAction(makeAddr("payer"), PRICE, bytes32(0));
        factory.reclaim(a, key, next, _sign(vault, 0, next, keyPk));

        vm.expectRevert(JauntFactory.AlreadyClosed.selector);
        factory.execute(a, key);
    }

    function test_reclaimLeftoverAfterExecute() public {
        JauntFactory.Action memory a = _transferAction(merchant, PRICE, bytes32(0));
        address vault = factory.predict(a, key);
        usd.mint(vault, PRICE + 3e18);
        factory.execute(a, key);
        uint256 left = usd.balanceOf(vault);
        assertEq(left, 3e18 - TIP);

        address payer = makeAddr("payer");
        JauntFactory.Action memory next = _transferAction(payer, left, bytes32(0));
        next.maxTip = 0;
        factory.reclaim(a, key, next, _sign(vault, 0, next, keyPk));
        assertEq(usd.balanceOf(payer), left);
    }

    // ------------------------------------------------------------ fallback

    function test_fallbackBeforeExpiryReverts() public {
        JauntFactory.Action memory a = _payInvoiceAction(_invoice());
        usd.mint(factory.predict(a, key), PRICE);
        vm.expectRevert(abi.encodeWithSelector(JauntFactory.NotExpired.selector, a.expiry));
        factory.fallbackToPayee(a, key);
    }

    function test_fallbackAfter90Days() public {
        uint256 id = _invoice();
        JauntFactory.Action memory a = _payInvoiceAction(id);
        address vault = factory.predict(a, key);
        usd.mint(vault, PRICE + TIP);
        vm.warp(a.expiry + 1);

        vm.expectEmit(true, true, true, true, address(factory));
        emit JauntFactory.FallbackCredit(vault, factory.hashAction(a), a.ref, merchant, PRICE + TIP);
        vm.prank(stranger);
        factory.fallbackToPayee(a, key);

        assertEq(usd.balanceOf(merchant), PRICE + TIP);
        assertEq(usd.balanceOf(stranger), 0, "fallback pays no tip");
        assertTrue(factory.closed(vault));
    }

    function test_fallbackWithNothingReverts() public {
        JauntFactory.Action memory a = _transferAction(merchant, PRICE, bytes32(0));
        vm.warp(a.expiry + 1);
        vm.expectRevert(JauntFactory.NothingToSweep.selector);
        factory.fallbackToPayee(a, key);
    }

    function test_fallbackNeedsAddress() public {
        JauntFactory.Action memory a = _transferAction(merchant, PRICE, bytes32(0));
        a.fallbackTo = address(0);
        vm.warp(a.expiry + 1);
        vm.expectRevert(JauntFactory.NoFallbackAddress.selector);
        factory.fallbackToPayee(a, key);
    }

    // ------------------------------------------------------------ fuzz

    function testFuzz_valueConserved(uint96 amount, uint96 extra, uint96 maxTip) public {
        vm.assume(amount > 0);
        JauntFactory.Action memory a = _transferAction(merchant, amount, bytes32(0));
        a.maxTip = maxTip;
        address vault = factory.predict(a, key);
        uint256 funded = uint256(amount) + extra;
        usd.mint(vault, funded);

        vm.prank(executor);
        factory.execute(a, key);

        uint256 paid = usd.balanceOf(merchant);
        uint256 tip = usd.balanceOf(executor);
        uint256 left = usd.balanceOf(vault);
        assertEq(paid, amount);
        assertEq(paid + tip + left, funded, "no value created or lost");
        assertLe(tip, maxTip);
    }

    function testFuzz_predictMatchesDeploy(bytes32 ref, address k, uint96 amount) public {
        vm.assume(amount > 0 && k != address(0));
        JauntFactory.Action memory a = _transferAction(merchant, amount, ref);
        address predicted = factory.predict(a, k);
        usd.mint(predicted, amount);
        factory.execute(a, k);
        assertGt(predicted.code.length, 0);
        assertEq(JauntVault(predicted).factory(), address(factory));
    }

    function testFuzz_approvalNeverOutlivesAction(uint96 amount) public {
        vm.assume(amount > 0);
        RecordingTarget target = new RecordingTarget();
        JauntFactory.Action memory a = JauntFactory.Action({
            token: address(usd),
            amount: amount,
            maxTip: 0,
            target: address(target),
            data: abi.encodeCall(RecordingTarget.pull, (address(usd), amount, "x")),
            ref: bytes32(0),
            fallbackTo: merchant,
            expiry: uint64(block.timestamp + 1 days)
        });
        address vault = factory.predict(a, key);
        usd.mint(vault, amount);
        factory.execute(a, key);
        assertEq(usd.allowance(vault, address(target)), 0);
    }

    // ------------------------------------------------ paths found uncovered in review

    function test_reclaimWithExpiredNextReverts() public {
        JauntFactory.Action memory a = _transferAction(merchant, 5e18, "x");
        address vault = factory.predict(a, key);
        usd.mint(vault, 5e18);
        JauntFactory.Action memory next = _transferAction(stranger, 5e18, "r");
        next.expiry = uint64(block.timestamp - 1);
        bytes memory sig = _sign(vault, 0, next, keyPk);
        vm.expectRevert(abi.encodeWithSelector(JauntFactory.Expired.selector, next.expiry));
        factory.reclaim(a, key, next, sig);
        assertEq(usd.balanceOf(vault), 5e18);
    }

    function test_tokenReturningFalseReverts() public {
        FalseToken f = new FalseToken();
        JauntFactory.Action memory a = _transferAction(merchant, 5e18, "f");
        a.token = address(f);
        a.target = address(f);
        address vault = factory.predict(a, key);
        f.mint(vault, 5e18);
        vm.expectRevert(JauntFactory.TokenOpFailed.selector);
        factory.execute(a, key);
        assertEq(f.balanceOf(vault), 5e18);
        assertFalse(factory.closed(vault));
    }
}
