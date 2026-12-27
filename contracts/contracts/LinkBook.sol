// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {MessageHashUtils} from "@openzeppelin/contracts/utils/cryptography/MessageHashUtils.sol";

/// @title LinkBook
/// @notice Invoices that need no transaction to create. The merchant shares the terms in a link; an
///         invoice's id is the hash of those terms, so nobody can change one without changing its id.
///         Nothing is written on chain until it is paid. The payer is not recorded, only a receipt
///         commitment the payer can later prove with their receipt key.
/// @dev    No owner, no upgrade, holds no funds. `receiptFor` and `verifyReceipt` match InvoiceBook's.
contract LinkBook {
    using SafeERC20 for IERC20;

    struct Terms {
        address token;
        address payee;
        uint256 amount;
        uint64 expiry; // last second at which it can be paid
        bytes32 memo; // hash of a secret from the link and the off-chain note; makes every invoice unique
    }

    /// @notice The receipt of a paid invoice, or zero.
    mapping(uint256 id => bytes32) public receiptOf;
    /// @notice How many invoices have been paid.
    uint256 public paidCount;

    event InvoicePaid(
        uint256 indexed id,
        address indexed payee,
        address token,
        uint256 amount,
        uint64 expiry,
        bytes32 memo,
        bytes32 receipt
    );

    error ZeroAmount();
    error ZeroPayee();
    error AlreadyPaid(uint256 id);
    error InvoiceExpired(uint256 id);
    error EmptyReceipt();

    /// @notice An invoice's id: its terms, bound to this chain and this contract.
    function idOf(Terms calldata t) public view returns (uint256) {
        return uint256(keccak256(abi.encode(block.chainid, address(this), t)));
    }

    /// @notice Pays the invoice with these terms from the caller, once.
    function pay(Terms calldata t, bytes32 receipt) external returns (uint256 id) {
        if (receipt == bytes32(0)) revert EmptyReceipt();
        if (t.amount == 0) revert ZeroAmount();
        if (t.payee == address(0)) revert ZeroPayee();
        id = idOf(t);
        if (receiptOf[id] != bytes32(0)) revert AlreadyPaid(id);
        if (block.timestamp > t.expiry) revert InvoiceExpired(id);

        receiptOf[id] = receipt;
        ++paidCount;
        IERC20(t.token).safeTransferFrom(msg.sender, t.payee, t.amount);
        emit InvoicePaid(id, t.payee, t.token, t.amount, t.expiry, t.memo, receipt);
    }

    /// @notice The receipt commitment for invoice `id` and a payer's receipt key.
    function receiptFor(uint256 id, address receiptKey) public pure returns (bytes32) {
        return keccak256(abi.encode(id, receiptKey));
    }

    /// @notice Checks a payer's proof of payment: a signature over `challenge` by the receipt key.
    function verifyReceipt(uint256 id, bytes32 challenge, bytes calldata sig) external view returns (bool) {
        bytes32 receipt = receiptOf[id];
        if (receipt == bytes32(0)) return false;
        bytes32 digest = MessageHashUtils.toEthSignedMessageHash(
            keccak256(abi.encode("JAUNT_RECEIPT_V1", block.chainid, address(this), id, challenge))
        );
        (address signer, ECDSA.RecoverError err,) = ECDSA.tryRecover(digest, sig);
        return err == ECDSA.RecoverError.NoError && receipt == receiptFor(id, signer);
    }
}
