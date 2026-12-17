// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {MessageHashUtils} from "@openzeppelin/contracts/utils/cryptography/MessageHashUtils.sol";

/// @title InvoiceBook
/// @notice Immutable on-chain invoices. Anyone can pay one; the payer is not recorded,
///         only a receipt commitment the payer can later prove with their receipt key.
contract InvoiceBook {
    using SafeERC20 for IERC20;

    struct Invoice {
        address token;
        address payee;
        uint256 amount;
        uint64 expiry;
        bool paid;
        bytes32 memo; // hash of off-chain invoice details
        bytes32 receipt; // keccak256(abi.encode(id, receiptKey)), set on payment
    }

    Invoice[] internal _invoices;

    event InvoiceCreated(
        uint256 indexed id, address indexed payee, address token, uint256 amount, uint64 expiry, bytes32 memo
    );
    event InvoicePaid(uint256 indexed id, bytes32 receipt);

    error ZeroAmount();
    error ZeroPayee();
    error BadExpiry();
    error UnknownInvoice(uint256 id);
    error AlreadyPaid(uint256 id);
    error InvoiceExpired(uint256 id);
    error EmptyReceipt();

    function create(address token, uint256 amount, address payee, uint64 expiry, bytes32 memo)
        external
        returns (uint256 id)
    {
        if (amount == 0) revert ZeroAmount();
        if (payee == address(0)) revert ZeroPayee();
        if (expiry <= block.timestamp) revert BadExpiry();
        id = _invoices.length;
        _invoices.push(Invoice(token, payee, amount, expiry, false, memo, bytes32(0)));
        emit InvoiceCreated(id, payee, token, amount, expiry, memo);
    }

    /// @notice Pays invoice `id` from the caller. Invoices are immutable once created.
    function pay(uint256 id, bytes32 receipt) external {
        if (id >= _invoices.length) revert UnknownInvoice(id);
        if (receipt == bytes32(0)) revert EmptyReceipt();
        Invoice storage inv = _invoices[id];
        if (inv.paid) revert AlreadyPaid(id);
        if (block.timestamp > inv.expiry) revert InvoiceExpired(id);

        inv.paid = true;
        inv.receipt = receipt;
        IERC20(inv.token).safeTransferFrom(msg.sender, inv.payee, inv.amount);
        emit InvoicePaid(id, receipt);
    }

    function invoice(uint256 id) external view returns (Invoice memory) {
        if (id >= _invoices.length) revert UnknownInvoice(id);
        return _invoices[id];
    }

    function count() external view returns (uint256) {
        return _invoices.length;
    }

    /// @notice The receipt commitment for invoice `id` and a payer's receipt key.
    function receiptFor(uint256 id, address receiptKey) public pure returns (bytes32) {
        return keccak256(abi.encode(id, receiptKey));
    }

    /// @notice Checks a payer's proof of payment: a signature over `challenge` by the receipt key.
    function verifyReceipt(uint256 id, bytes32 challenge, bytes calldata sig) external view returns (bool) {
        if (id >= _invoices.length) return false;
        bytes32 digest = MessageHashUtils.toEthSignedMessageHash(
            keccak256(abi.encode("JAUNT_RECEIPT_V1", block.chainid, address(this), id, challenge))
        );
        (address signer, ECDSA.RecoverError err,) = ECDSA.tryRecover(digest, sig);
        if (err != ECDSA.RecoverError.NoError) return false;
        Invoice storage inv = _invoices[id];
        return inv.paid && inv.receipt == receiptFor(id, signer);
    }
}
