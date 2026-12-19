// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

/// @dev A token whose approve reports failure by returning false instead of reverting.
contract FalseToken is ERC20 {
    constructor() ERC20("False", "FALSE") {}

    function mint(address to, uint256 v) external {
        _mint(to, v);
    }

    function approve(address, uint256) public pure override returns (bool) {
        return false;
    }
}
