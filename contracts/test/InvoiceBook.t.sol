// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {MessageHashUtils} from "@openzeppelin/contracts/utils/cryptography/MessageHashUtils.sol";
import {InvoiceBook} from "../contracts/InvoiceBook.sol";
import {MockERC20} from "./mocks/MockERC20.sol";

contract InvoiceBookTest is Test {
    InvoiceBook book;
    MockERC20 usd;
    address merchant = makeAddr("merchant");
    address payer = makeAddr("payer");
    uint256 receiptPk = 0xC0FFEE;
    address receiptKey;

    uint256 constant PRICE = 25e18;

    function setUp() public {
        vm.warp(1_766_000_000);
        book = new InvoiceBook();
        usd = new MockERC20();
        receiptKey = vm.addr(receiptPk);
        usd.mint(payer, 100e18);
        vm.prank(payer);
        usd.approve(address(book), type(uint256).max);
    }

    function _create() internal returns (uint256 id) {
        vm.prank(merchant);
        id = book.create(address(usd), PRICE, merchant, uint64(block.timestamp + 3 days), keccak256("order-42"));
    }

    function _prove(uint256 id, bytes32 challenge, uint256 pk) internal view returns (bytes memory) {
        bytes32 digest = MessageHashUtils.toEthSignedMessageHash(
            keccak256(abi.encode("JAUNT_RECEIPT_V1", block.chainid, address(book), id, challenge))
        );
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(pk, digest);
        return abi.encodePacked(r, s, v);
    }

    function test_createRejectsBadInput() public {
        vm.expectRevert(InvoiceBook.ZeroAmount.selector);
        book.create(address(usd), 0, merchant, uint64(block.timestamp + 1), 0);
        vm.expectRevert(InvoiceBook.ZeroPayee.selector);
        book.create(address(usd), PRICE, address(0), uint64(block.timestamp + 1), 0);
        vm.expectRevert(InvoiceBook.BadExpiry.selector);
        book.create(address(usd), PRICE, merchant, uint64(block.timestamp), 0);
    }

    function test_receiptCommitmentStored() public {
        uint256 id = _create();
        bytes32 receipt = book.receiptFor(id, receiptKey);

        vm.expectEmit(true, false, false, true, address(book));
        emit InvoiceBook.InvoicePaid(id, receipt);
        vm.prank(payer);
        book.pay(id, receipt);

        InvoiceBook.Invoice memory inv = book.invoice(id);
        assertTrue(inv.paid);
        assertEq(inv.receipt, receipt);
        assertEq(usd.balanceOf(merchant), PRICE);
    }

    function test_invoicePaidOnce() public {
        uint256 id = _create();
        vm.startPrank(payer);
        book.pay(id, bytes32(uint256(1)));
        vm.expectRevert(abi.encodeWithSelector(InvoiceBook.AlreadyPaid.selector, id));
        book.pay(id, bytes32(uint256(2)));
        vm.stopPrank();
        assertEq(usd.balanceOf(merchant), PRICE, "paid exactly once");
    }

    function test_expiredInvoiceRejects() public {
        uint256 id = _create();
        vm.warp(block.timestamp + 3 days + 1);
        vm.prank(payer);
        vm.expectRevert(abi.encodeWithSelector(InvoiceBook.InvoiceExpired.selector, id));
        book.pay(id, bytes32(uint256(1)));
    }

    function test_unknownInvoiceRejects() public {
        vm.expectRevert(abi.encodeWithSelector(InvoiceBook.UnknownInvoice.selector, 7));
        book.pay(7, bytes32(uint256(1)));
    }

    function test_emptyReceiptRejects() public {
        uint256 id = _create();
        vm.prank(payer);
        vm.expectRevert(InvoiceBook.EmptyReceipt.selector);
        book.pay(id, bytes32(0));
    }

    function test_invoiceImmutable() public {
        uint256 id = _create();
        InvoiceBook.Invoice memory before = book.invoice(id);
        // No function other than pay() writes to an invoice; pay() only flips paid and sets receipt.
        (bool ok,) = address(book).call(abi.encodeWithSignature("setAmount(uint256,uint256)", id, 1));
        assertFalse(ok);
        vm.prank(payer);
        book.pay(id, bytes32(uint256(1)));
        InvoiceBook.Invoice memory afterPay = book.invoice(id);
        assertEq(afterPay.amount, before.amount);
        assertEq(afterPay.payee, before.payee);
        assertEq(afterPay.token, before.token);
        assertEq(afterPay.expiry, before.expiry);
        assertEq(afterPay.memo, before.memo);
    }

    function test_verifyReceiptAcceptsHolder() public {
        uint256 id = _create();
        bytes32 receipt = book.receiptFor(id, receiptKey);
        vm.prank(payer);
        book.pay(id, receipt);
        bytes32 challenge = keccak256("prove-it");
        assertTrue(book.verifyReceipt(id, challenge, _prove(id, challenge, receiptPk)));
    }

    function test_verifyReceiptRejectsOthers() public {
        uint256 id = _create();
        bytes32 receipt = book.receiptFor(id, receiptKey);
        vm.prank(payer);
        book.pay(id, receipt);
        bytes32 challenge = keccak256("prove-it");
        assertFalse(book.verifyReceipt(id, challenge, _prove(id, challenge, 0xBAD)));
        assertFalse(book.verifyReceipt(id, keccak256("other"), _prove(id, challenge, receiptPk)), "bound to challenge");
        assertFalse(book.verifyReceipt(id, challenge, hex"1234"), "malformed sig");
        assertFalse(book.verifyReceipt(99, challenge, _prove(99, challenge, receiptPk)), "unknown id");
    }

    function test_verifyReceiptFalseWhenUnpaid() public {
        uint256 id = _create();
        bytes32 challenge = keccak256("prove-it");
        assertFalse(book.verifyReceipt(id, challenge, _prove(id, challenge, receiptPk)));
    }

    function test_readingUnknownInvoiceReverts() public {
        vm.expectRevert(abi.encodeWithSelector(InvoiceBook.UnknownInvoice.selector, 999));
        book.invoice(999);
    }
}
