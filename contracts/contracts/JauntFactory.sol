// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {MessageHashUtils} from "@openzeppelin/contracts/utils/cryptography/MessageHashUtils.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {JauntVault} from "./JauntVault.sol";

/// @title JauntFactory
/// @notice Private intent addresses. A payer commits to one action and a one-time reclaim
///         key; together they fix a vault address. Anyone who funds that address with the
///         committed token can have the action executed by anyone. If the action can't run,
///         only the holder of the reclaim key can redirect the funds. After the action's
///         expiry, anything left goes to the committed fallback address.
/// @dev    No owner, no upgrade, no pooled funds: each vault holds one payment.
contract JauntFactory is ReentrancyGuard {
    struct Action {
        address token; // ERC-20 the vault holds and spends
        uint256 amount; // exact amount the action must spend
        uint256 maxTip; // most the caller may keep from any surplus
        address target; // contract the vault calls
        bytes data; // calldata for `target`
        bytes32 ref; // payment reference or receipt commitment, emitted on execution
        address fallbackTo; // receives the vault balance after `expiry`
        uint64 expiry; // last timestamp at which `execute` may run
    }

    bytes32 public immutable vaultCodeHash;

    /// @notice A vault is closed once its committed action ran, was redirected or fell back.
    mapping(address vault => bool) public closed;
    /// @notice Next reclaim nonce per vault; prevents signature replay.
    mapping(address vault => uint256) public reclaimNonce;

    event Executed(
        address indexed vault,
        bytes32 indexed actionHash,
        address indexed target,
        bytes32 ref,
        uint256 amount,
        uint256 tip,
        address caller
    );
    event Reclaimed(address indexed vault, bytes32 indexed actionHash, uint256 nonce, bytes32 nextActionHash, uint256 tip);
    event FallbackCredit(
        address indexed vault, bytes32 indexed actionHash, bytes32 ref, address indexed fallbackTo, uint256 amount
    );

    error Expired(uint64 expiry);
    error NotExpired(uint64 expiry);
    error AlreadyClosed();
    error Underfunded(uint256 have, uint256 need);
    error SpendMismatch(uint256 spent, uint256 expected);
    error TokenOpFailed();
    error NotAContract(address token);
    error BadReclaimSig();
    error NoFallbackAddress();
    error NothingToSweep();
    error ZeroAmount();

    constructor() {
        vaultCodeHash = keccak256(type(JauntVault).creationCode);
    }

    // ------------------------------------------------------------------ views

    function hashAction(Action calldata a) public pure returns (bytes32) {
        return keccak256(abi.encode(a));
    }

    function vaultSalt(bytes32 actionHash, address reclaimKey) public pure returns (bytes32) {
        return keccak256(abi.encode(actionHash, reclaimKey));
    }

    /// @notice The address to pay for `a`, given the payer's reclaim key.
    function predict(Action calldata a, address reclaimKey) external view returns (address) {
        return _predict(vaultSalt(hashAction(a), reclaimKey));
    }

    /// @notice The message a reclaim key signs (EIP-191) to redirect a vault to `next`.
    function reclaimDigest(address vault, uint256 nonce, bytes32 nextActionHash) public view returns (bytes32) {
        return MessageHashUtils.toEthSignedMessageHash(
            keccak256(abi.encode("JAUNT_RECLAIM_V1", block.chainid, address(this), vault, nonce, nextActionHash))
        );
    }

    // --------------------------------------------------------------- actions

    /// @notice Runs the committed action. Callable by anyone; the caller keeps up to `maxTip`.
    function execute(Action calldata a, address reclaimKey) external nonReentrant returns (uint256 tip) {
        if (block.timestamp > a.expiry) revert Expired(a.expiry);
        bytes32 h = hashAction(a);
        address vault = _ensureVault(vaultSalt(h, reclaimKey));
        if (closed[vault]) revert AlreadyClosed();
        closed[vault] = true;

        tip = _run(vault, a, msg.sender);
        emit Executed(vault, h, a.target, a.ref, a.amount, tip, msg.sender);
    }

    /// @notice Redirects a vault to a new action, authorised by the reclaim key's signature.
    ///         Works before execution (e.g. the invoice expired) and after it (leftover funds).
    function reclaim(Action calldata a, address reclaimKey, Action calldata next, bytes calldata sig)
        external
        nonReentrant
        returns (uint256 tip)
    {
        if (block.timestamp > next.expiry) revert Expired(next.expiry);
        bytes32 h = hashAction(a);
        address vault = _ensureVault(vaultSalt(h, reclaimKey));

        uint256 nonce = reclaimNonce[vault]++;
        bytes32 nextHash = hashAction(next);
        if (ECDSA.recover(reclaimDigest(vault, nonce, nextHash), sig) != reclaimKey) revert BadReclaimSig();
        closed[vault] = true;

        tip = _run(vault, next, msg.sender);
        emit Reclaimed(vault, h, nonce, nextHash, tip);
    }

    /// @notice After expiry, sends the whole vault balance to the committed fallback address,
    ///         recording `ref` so the payer can later claim the credit with their receipt.
    function fallbackToPayee(Action calldata a, address reclaimKey) external nonReentrant returns (uint256 amount) {
        if (block.timestamp <= a.expiry) revert NotExpired(a.expiry);
        if (a.fallbackTo == address(0)) revert NoFallbackAddress();
        bytes32 h = hashAction(a);
        address vault = _ensureVault(vaultSalt(h, reclaimKey));
        _requireContract(a.token);

        amount = IERC20(a.token).balanceOf(vault);
        if (amount == 0) revert NothingToSweep();
        closed[vault] = true;

        _tokenCall(vault, a.token, abi.encodeCall(IERC20.transfer, (a.fallbackTo, amount)));
        emit FallbackCredit(vault, h, a.ref, a.fallbackTo, amount);
    }

    // -------------------------------------------------------------- internal

    function _run(address vault, Action calldata a, address tipTo) internal returns (uint256 tip) {
        if (a.amount == 0) revert ZeroAmount();
        _requireContract(a.token);
        IERC20 token = IERC20(a.token);

        uint256 before = token.balanceOf(vault);
        if (before < a.amount) revert Underfunded(before, a.amount);

        _tokenCall(vault, a.token, abi.encodeCall(IERC20.approve, (a.target, a.amount)));
        JauntVault(vault).exec(a.target, a.data);
        _tokenCall(vault, a.token, abi.encodeCall(IERC20.approve, (a.target, 0)));

        uint256 afterBal = token.balanceOf(vault);
        uint256 spent = before > afterBal ? before - afterBal : 0;
        if (afterBal > before || spent != a.amount) revert SpendMismatch(spent, a.amount);

        tip = afterBal < a.maxTip ? afterBal : a.maxTip;
        if (tip > 0) _tokenCall(vault, a.token, abi.encodeCall(IERC20.transfer, (tipTo, tip)));
    }

    function _ensureVault(bytes32 salt) internal returns (address vault) {
        vault = _predict(salt);
        if (vault.code.length == 0) {
            vault = address(new JauntVault{salt: salt}());
        }
    }

    function _predict(bytes32 salt) internal view returns (address) {
        return address(uint160(uint256(keccak256(abi.encodePacked(bytes1(0xff), address(this), salt, vaultCodeHash)))));
    }

    /// @dev Token calls made by the vault; accepts tokens that return nothing or `true`.
    function _tokenCall(address vault, address token, bytes memory data) internal {
        bytes memory ret = JauntVault(vault).exec(token, data);
        if (ret.length != 0 && (ret.length != 32 || !abi.decode(ret, (bool)))) revert TokenOpFailed();
    }

    function _requireContract(address token) internal view {
        if (token.code.length == 0) revert NotAContract(token);
    }
}
