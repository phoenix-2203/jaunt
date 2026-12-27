// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {LinkBook} from "../../contracts/LinkBook.sol";

/// @dev A hostile token that tries to pay the same invoice again from inside its own transfer.
contract ReentrantPayToken {
    LinkBook immutable book;
    LinkBook.Terms t;
    bool public tried;
    bool public gotIn;

    constructor(LinkBook b) {
        book = b;
    }

    function arm(LinkBook.Terms memory terms) external {
        t = terms;
    }

    function transferFrom(address, address, uint256) external returns (bool) {
        if (!tried) {
            tried = true;
            try book.pay(t, bytes32(uint256(2))) {
                gotIn = true;
            } catch {}
        }
        return true;
    }
}
