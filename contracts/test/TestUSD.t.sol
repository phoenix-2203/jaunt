// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {TestUSD} from "../contracts/testnet/TestUSD.sol";

contract TestUSDTest is Test {
    function test_mintCapped() public {
        TestUSD t = new TestUSD();
        t.mint(address(this), 1_000e18);
        assertEq(t.balanceOf(address(this)), 1_000e18);
        vm.expectRevert(abi.encodeWithSelector(TestUSD.MintTooLarge.selector, 1_000e18 + 1));
        t.mint(address(this), 1_000e18 + 1);
    }

    function test_refusesMainnet() public {
        vm.chainId(56);
        vm.expectRevert(TestUSD.NotOnTestnet.selector);
        new TestUSD();
    }
}
