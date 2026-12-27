// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";

/// @dev Pulls less than it is approved for.
contract StingyTarget {
    function pull(address token, uint256 amount) external {
        IERC20(token).transferFrom(msg.sender, address(this), amount / 2);
    }
}

/// @dev Pulls exactly what it is told and records the call.
contract RecordingTarget {
    using SafeERC20 for IERC20;

    uint256 public calls;
    bytes32 public lastTag;

    function pull(address token, uint256 amount, bytes32 tag) external {
        calls++;
        lastTag = tag;
        IERC20(token).safeTransferFrom(msg.sender, address(this), amount);
    }
}

/// @dev Tries to re-enter the factory during execution.
contract ReentrantTarget {
    address public factory;
    bytes public payload;

    function arm(address f, bytes calldata p) external {
        factory = f;
        payload = p;
    }

    function poke() external {
        (bool ok, bytes memory ret) = factory.call(payload);
        if (!ok) {
            assembly {
                revert(add(ret, 32), mload(ret))
            }
        }
    }
}

/// @dev Takes the approved token, and wastes gas while doing it.
contract GasBurner {
    uint256[] sink;

    fallback() external {
        for (uint256 i; i < 60; ++i) sink.push(i + 1);
        address usd = abi.decode(msg.data.length == 0 ? abi.encode(address(0)) : msg.data, (address));
        if (usd != address(0)) IERC20Like(usd).transferFrom(msg.sender, address(this), 1);
    }
}

interface IERC20Like {
    function transferFrom(address, address, uint256) external returns (bool);
}
