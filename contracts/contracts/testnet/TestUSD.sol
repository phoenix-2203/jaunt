// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

/// @title TestUSD
/// @notice Valueless test stablecoin for BNB testnet demos. Anyone can mint up to 1,000 per call.
///         Never deploy to mainnet: the mainnet app uses real BSC-USD.
contract TestUSD is ERC20 {
    uint256 public constant MAX_MINT = 1_000e18;

    error MintTooLarge(uint256 amount);
    error NotOnTestnet();

    constructor() ERC20("Jaunt Test USD", "tUSDT") {
        if (block.chainid == 56) revert NotOnTestnet();
    }

    function mint(address to, uint256 amount) external {
        if (amount > MAX_MINT) revert MintTooLarge(amount);
        _mint(to, amount);
    }
}
