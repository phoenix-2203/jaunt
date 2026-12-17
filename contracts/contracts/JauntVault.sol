// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

/// @title JauntVault
/// @notice One-payment receiving address. It holds whatever is sent to it and can only
///         act when its factory tells it to. It has no owner, no upgrade path and no logic
///         of its own: every rule lives in JauntFactory.
contract JauntVault {
    address public immutable factory;

    error NotFactory();
    error CallFailed(bytes reason);

    constructor() {
        factory = msg.sender;
    }

    /// @dev Performs one call on behalf of the vault. Only the factory may call this.
    function exec(address target, bytes calldata data) external returns (bytes memory) {
        if (msg.sender != factory) revert NotFactory();
        (bool ok, bytes memory ret) = target.call(data);
        if (!ok) revert CallFailed(ret);
        return ret;
    }
}
