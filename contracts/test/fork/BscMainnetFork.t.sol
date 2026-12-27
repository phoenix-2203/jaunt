// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test, console} from "forge-std/Test.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {JauntFactory} from "../../contracts/JauntFactory.sol";
import {InvoiceBook} from "../../contracts/InvoiceBook.sol";
import {LinkBook} from "../../contracts/LinkBook.sol";

/// @notice Runs Jaunt against real BSC-USD on a fork of BNB Smart Chain mainnet.
///         Skipped unless BSC_RPC_URL is set, so the default suite stays offline.
contract BscMainnetForkTest is Test {
    IERC20 constant BSC_USD = IERC20(0x55d398326f99059fF775485246999027B3197955);

    JauntFactory factory;
    InvoiceBook book;
    uint256 keyPk = 0xA11CE;
    address key;
    address merchant = makeAddr("merchant");
    address executor = makeAddr("executor");

    function setUp() public {
        string memory rpc = vm.envOr("BSC_RPC_URL", string(""));
        if (bytes(rpc).length == 0) {
            vm.skip(true);
            return;
        }
        vm.createSelectFork(rpc);
        assertEq(block.chainid, 56, "expected BNB Smart Chain mainnet");
        factory = new JauntFactory();
        book = new InvoiceBook();
        key = vm.addr(keyPk);
    }

    function test_fork_payInvoiceWithRealBscUsd() public {
        vm.prank(merchant);
        uint256 id = book.create(address(BSC_USD), 25e18, merchant, uint64(block.timestamp + 3 days), keccak256("o-1"));
        bytes32 receipt = book.receiptFor(id, key);
        JauntFactory.Action memory a = JauntFactory.Action({
            token: address(BSC_USD),
            amount: 25e18,
            maxTip: 0.01e18,
            target: address(book),
            data: abi.encodeCall(InvoiceBook.pay, (id, receipt)),
            ref: receipt,
            fallbackTo: merchant,
            expiry: uint64(block.timestamp + 90 days)
        });
        address vault = factory.predict(a, key);
        deal(address(BSC_USD), vault, 25.01e18);

        uint256 g = gasleft();
        vm.prank(executor);
        factory.execute(a, key);
        uint256 used = g - gasleft();
        console.log("execute (deploy vault + pay invoice) gas:", used);

        assertEq(BSC_USD.balanceOf(merchant), 25e18);
        assertEq(BSC_USD.balanceOf(executor), 0.01e18);
        assertTrue(book.invoice(id).paid);
    }

    function test_fork_plainTransferWithReference() public {
        JauntFactory.Action memory a = JauntFactory.Action({
            token: address(BSC_USD),
            amount: 10e18,
            maxTip: 0.01e18,
            target: address(BSC_USD),
            data: abi.encodeCall(IERC20.transfer, (merchant, 10e18)),
            ref: keccak256("rent-december"),
            fallbackTo: merchant,
            expiry: uint64(block.timestamp + 90 days)
        });
        address vault = factory.predict(a, key);
        deal(address(BSC_USD), vault, 10.01e18);

        uint256 g = gasleft();
        factory.execute(a, key);
        console.log("execute (deploy vault + transfer) gas:", g - gasleft());
        assertEq(BSC_USD.balanceOf(merchant), 10e18);
    }

    /// A link invoice through the factory that is live on mainnet, not a fresh copy of it.
    function test_fork_payLinkInvoiceThroughLiveFactory() public {
        JauntFactory live = JauntFactory(0x8914a780af469CbA642584FA70641474C4e24526);
        LinkBook links = new LinkBook();
        LinkBook.Terms memory t =
            LinkBook.Terms(address(BSC_USD), merchant, 25e18, uint64(block.timestamp + 3 days), keccak256("o-2"));
        uint256 id = links.idOf(t);
        bytes32 receipt = links.receiptFor(id, key);
        JauntFactory.Action memory a = JauntFactory.Action({
            token: address(BSC_USD),
            amount: 25e18,
            maxTip: 0.02e18,
            target: address(links),
            data: abi.encodeCall(LinkBook.pay, (t, receipt)),
            ref: receipt,
            fallbackTo: merchant,
            expiry: uint64(t.expiry + 90 days)
        });
        address vault = live.predict(a, key);
        deal(address(BSC_USD), vault, 25.02e18);

        uint256 g = gasleft();
        vm.prank(executor);
        live.execute(a, key);
        console.log("execute (deploy vault + pay link invoice) gas:", g - gasleft());
        assertEq(BSC_USD.balanceOf(merchant), 25e18);
        assertEq(BSC_USD.balanceOf(executor), 0.02e18);
        assertEq(links.receiptOf(id), receipt);
    }
}
