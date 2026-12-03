// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Test} from "forge-std/Test.sol";
import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {SafeCast} from "@openzeppelin/contracts/utils/math/SafeCast.sol";
import {PoolManager} from "@uniswap/v4-core/src/PoolManager.sol";
import {IHooks} from "@uniswap/v4-core/src/interfaces/IHooks.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {ModifyLiquidityParams} from "@uniswap/v4-core/src/types/PoolOperation.sol";
import {PoolModifyLiquidityTest} from "@uniswap/v4-core/src/test/PoolModifyLiquidityTest.sol";
import {ContestFeeVault} from "../src/ContestFeeVault.sol";
import {Contest} from "../src/Contest.sol";

contract Coin is ERC20 {
    address public creator;

    constructor(address creator_) ERC20("Coin", "COIN") {
        creator = creator_;
    }

    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }
}

contract ContestTest is Test {
    uint160 constant SQRT_PRICE_1_1 = 79228162514264337593543950336;

    PoolManager manager;
    PoolModifyLiquidityTest lp;
    ContestFeeVault vault;
    Contest contest;
    Coin coin;
    address dev = makeAddr("dev");
    address sponsor = makeAddr("sponsor");
    address a = makeAddr("a");
    address b = makeAddr("b");
    address c = makeAddr("c");
    address d = makeAddr("d");

    function setUp() public {
        vm.warp(1_800_000_000);
        manager = new PoolManager(address(this));
        lp = new PoolModifyLiquidityTest(manager);
        vault = new ContestFeeVault(address(this), makeAddr("treasury"));
        // 2% on contest prizes, 0.3% on buys, half of both to the coin's creator.
        contest = new Contest(address(this), manager, payable(address(vault)), IHooks(address(0)), 3000, 60, 200, 30, 5000);
        coin = new Coin(dev);
        PoolKey memory k = contest.keyFor(address(coin));
        manager.initialize(k, SQRT_PRICE_1_1);
        coin.mint(address(this), 1e30);
        coin.approve(address(lp), type(uint256).max);
        vm.deal(address(this), 1e24);
        lp.modifyLiquidity{value: 1e21}(k, ModifyLiquidityParams({tickLower: -887_220, tickUpper: 887_220, liquidityDelta: SafeCast.toInt256(1e21), salt: 0}), "");
        for (uint256 i; i < 4; i++) vm.deal([a, b, c, d][i], 100 ether);
        vm.deal(sponsor, 100 ether);
    }

    receive() external payable {}

    function _split3() internal pure returns (uint16[] memory s) {
        s = new uint16[](3);
        s[0] = 5000;
        s[1] = 3000;
        s[2] = 2000;
    }

    function _create(uint16[] memory split) internal returns (uint256 id) {
        vm.prank(sponsor);
        id = contest.create{value: 10 ether}(address(coin), 1 days, split, "buy week");
    }

    function _buy(address w, uint256 v) internal returns (uint256) {
        vm.prank(w);
        return contest.buy{value: v}(address(coin), 0, block.timestamp);
    }

    function test_topBuyersWin_inOrder() public {
        uint256 id = _create(_split3());
        assertEq(contest.getContest(id).prize, 9.8 ether);
        _buy(a, 1 ether);
        _buy(b, 3 ether);
        _buy(c, 2 ether);
        _buy(d, 0.5 ether);
        _buy(a, 0.1 ether); // a adds a little
        vm.expectRevert(Contest.NotOver.selector);
        contest.finalize(id);
        vm.warp(block.timestamp + 1 days);
        contest.finalize(id);
        (address[] memory w,) = contest.winnersOf(id);
        assertEq(w.length, 3);
        assertEq(w[0], b);
        assertEq(w[1], c);
        assertEq(w[2], a);
        assertEq(contest.prizeOf(id, b), 4.9 ether);
        assertEq(contest.prizeOf(id, c), 2.94 ether);
        assertEq(contest.prizeOf(id, a), 1.96 ether);
        uint256 before = b.balance;
        vm.prank(d); // anyone can trigger it
        contest.claimPrize(id, b);
        assertEq(b.balance - before, 4.9 ether);
        vm.expectRevert(Contest.NoPrize.selector);
        contest.claimPrize(id, b);
        vm.expectRevert(Contest.NoPrize.selector);
        contest.claimPrize(id, d);
        vm.expectRevert(Contest.AlreadyFinal.selector);
        contest.finalize(id);
    }

    function test_sellersDropDown() public {
        uint256 id = _create(_split3());
        uint256 got = _buy(b, 5 ether);
        _buy(a, 1 ether);
        // b dumps most of it before the end: its score is capped at what it still holds.
        vm.prank(b);
        coin.transfer(dev, (got * 95) / 100);
        vm.warp(block.timestamp + 1 days);
        contest.finalize(id);
        (address[] memory w, uint256[] memory s) = contest.winnersOf(id);
        assertEq(w[0], a);
        assertEq(w[1], b);
        assertEq(s[1], got - (got * 95) / 100);
    }

    function test_unfilledPlacesAndEmptyContestsRefundTheSponsor() public {
        uint256 id = _create(_split3());
        _buy(a, 1 ether);
        vm.warp(block.timestamp + 1 days);
        uint256 before = sponsor.balance;
        contest.finalize(id);
        assertEq(sponsor.balance - before, 4.9 ether); // places 2 and 3 were unfilled
        uint256 id2 = _create(_split3());
        vm.warp(block.timestamp + 1 days);
        before = sponsor.balance;
        contest.finalize(id2);
        assertEq(sponsor.balance - before, 9.8 ether);
    }

    function test_buysOnlyCountWhileRunning_andFees() public {
        _buy(a, 1 ether); // no contest yet
        uint256 id = _create(_split3());
        assertEq(contest.bought(id, a), 0);
        _buy(a, 1 ether);
        assertGt(contest.bought(id, a), 0);
        // Creator's share: half of 0.2 (contest) + half of 0.3% of 2 HYPE of buys.
        assertEq(contest.owed(dev), 0.1 ether + 0.003 ether);
        vm.warp(block.timestamp + 1 days);
        uint256 x = contest.bought(id, a);
        _buy(a, 1 ether);
        assertEq(contest.bought(id, a), x);
        assertEq(contest.getContest(id).buyers, 1);
        assertEq(contest.contestsEntered(a)[0], id);
        contest.claim(dev);
        assertEq(dev.balance, 0.1045 ether); // three 1 HYPE buys by now
    }

    function test_candidateListKeepsTheTop30() public {
        uint256 id = _create(_split3());
        for (uint256 i; i < 35; i++) {
            address w = address(uint160(0x1000 + i));
            vm.deal(w, 10 ether);
            _buy(w, 0.01 ether * (i + 1));
        }
        (address[] memory wallets,,) = contest.standings(id);
        assertEq(wallets.length, 30);
        vm.warp(block.timestamp + 1 days);
        contest.finalize(id);
        (address[] memory w,) = contest.winnersOf(id);
        assertEq(w[0], address(uint160(0x1000 + 34)));
        assertEq(w[1], address(uint160(0x1000 + 33)));
    }

    function test_validation() public {
        uint16[] memory bad = new uint16[](2);
        bad[0] = 5000;
        bad[1] = 4000;
        vm.startPrank(sponsor);
        vm.expectRevert(Contest.BadContest.selector);
        contest.create{value: 1 ether}(address(coin), 1 days, bad, "");
        vm.expectRevert(Contest.BadContest.selector);
        contest.create{value: 1 ether}(address(coin), 10 minutes, _split3(), "");
        vm.expectRevert(Contest.BadContest.selector);
        contest.create(address(coin), 1 days, _split3(), "");
        vm.expectRevert(Contest.BadContest.selector);
        contest.create{value: 1 ether}(makeAddr("eoa"), 1 days, _split3(), "");
        for (uint256 i; i < 5; i++) contest.create{value: 1 ether}(address(coin), 1 days, _split3(), "");
        vm.expectRevert(Contest.TooManyLive.selector);
        contest.create{value: 1 ether}(address(coin), 1 days, _split3(), "");
        vm.stopPrank();
        vm.warp(block.timestamp + 1 days);
        vm.prank(sponsor);
        contest.create{value: 1 ether}(address(coin), 1 days, _split3(), ""); // ended ones were pruned
        vm.prank(a);
        vm.expectRevert(Contest.Expired.selector);
        contest.buy{value: 1 ether}(address(coin), 0, block.timestamp - 1);
        vm.expectRevert(Contest.InvalidConfig.selector);
        contest.setSettings(501, 0, 0);
        vm.expectRevert(Contest.InvalidConfig.selector);
        contest.setSettings(0, 101, 0);
    }

    /// Prizes paid plus the refund always equal the prize.
    function testFuzz_prizeAddsUp(uint8 n, uint64 seed) public {
        uint256 id = _create(_split3());
        uint256 k = bound(n, 0, 6);
        for (uint256 i; i < k; i++) {
            address w = address(uint160(0x2000 + i));
            vm.deal(w, 10 ether);
            _buy(w, 0.01 ether + (uint256(keccak256(abi.encode(seed, i))) % 1 ether));
        }
        vm.warp(block.timestamp + 1 days);
        contest.finalize(id);
        (address[] memory w,) = contest.winnersOf(id);
        uint256 sum = contest.getContest(id).refund;
        for (uint256 i; i < w.length; i++) sum += contest.prizeOf(id, w[i]);
        assertEq(sum, 9.8 ether);
    }
}
