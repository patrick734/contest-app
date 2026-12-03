// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Test} from "forge-std/Test.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {IHooks} from "@uniswap/v4-core/src/interfaces/IHooks.sol";
import {ContestFeeVault} from "../src/ContestFeeVault.sol";
import {Contest} from "../src/Contest.sol";

/// A buying contest on a live Montra coin on a fork of Elysium. Skipped unless ELYSIUM_RPC_URL is set.
///   ELYSIUM_RPC_URL=https://rpc.elysium.kinetiq.xyz forge test --match-contract ContestFork -vv
contract ContestForkTest is Test {
    address constant ROOM = 0x431387f7f22370553B15cC561cD325CFd0b70ac1;
    address constant ROOM_CREATOR = 0xB08Abe37b9Dd68cc6916061f05b8e75C4c5B5f31;

    function setUp() public {
        string memory url = vm.envOr("ELYSIUM_RPC_URL", string(""));
        if (bytes(url).length == 0) vm.skip(true);
        vm.createSelectFork(url);
    }

    function test_roomContest() public {
        ContestFeeVault vault = new ContestFeeVault(address(this), address(this));
        Contest c = new Contest(
            address(this),
            IPoolManager(0xE2e105d3F7209A9DA11f83cCf3E7398a753823F1),
            payable(address(vault)),
            IHooks(0x6b1216A40B65c83e9c9e18a562C446697B8cf8EC),
            8388608,
            200,
            200,
            30,
            5000
        );
        uint16[] memory split = new uint16[](2);
        split[0] = 7000;
        split[1] = 3000;
        vm.etch(ROOM_CREATOR, "");
        vm.deal(ROOM_CREATOR, 5 ether);
        vm.prank(ROOM_CREATOR);
        uint256 id = c.create{value: 1 ether}(ROOM, 1 days, split, "room week");
        assertTrue(c.getContest(id).official);
        address x = makeAddr("x");
        address y = makeAddr("y");
        vm.deal(x, 5 ether);
        vm.deal(y, 5 ether);
        vm.prank(x);
        uint256 gx = c.buy{value: 0.5 ether}(ROOM, 0, block.timestamp);
        vm.prank(y);
        uint256 gy = c.buy{value: 1 ether}(ROOM, 0, block.timestamp);
        assertEq(IERC20(ROOM).balanceOf(x), gx);
        emit log_named_decimal_uint("x bought", gx, 18);
        emit log_named_decimal_uint("y bought", gy, 18);
        vm.warp(block.timestamp + 1 days);
        c.finalize(id);
        (address[] memory w,) = c.winnersOf(id);
        assertEq(w[0], y);
        assertEq(w[1], x);
        c.claimPrize(id, y);
        assertEq(y.balance, 4 ether + 0.686 ether); // 70% of 0.98
    }
}
