// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {Ownable, Ownable2Step} from "@openzeppelin/contracts/access/Ownable2Step.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {SafeCast} from "@openzeppelin/contracts/utils/math/SafeCast.sol";
import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {IUnlockCallback} from "@uniswap/v4-core/src/interfaces/callback/IUnlockCallback.sol";
import {IHooks} from "@uniswap/v4-core/src/interfaces/IHooks.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {Currency} from "@uniswap/v4-core/src/types/Currency.sol";
import {BalanceDelta} from "@uniswap/v4-core/src/types/BalanceDelta.sol";
import {SwapParams} from "@uniswap/v4-core/src/types/PoolOperation.sol";
import {TickMath} from "@uniswap/v4-core/src/libraries/TickMath.sol";

/// @notice Montra coins expose the wallet that launched them.
interface ICreatorToken {
    function creator() external view returns (address);
}

/**
 * @title Contest
 * @notice Buying contests with HYPE prizes for any coin launched on Montra.
 *
 *          - A sponsor creates a contest on a coin: the prize (the HYPE sent, minus a fee), how long it runs, and how the
 *            prize splits between places (for example 50/30/20 for the top three).
 *          - While it runs, buys made through this contract's `buy` count: each wallet's score is the tokens it bought.
 *            The tokens go straight to the buyer. The top 30 buyers are tracked as candidates.
 *          - After it ends, anyone calls `finalize`: each candidate's score is capped at what it still holds, so buying
 *            and then selling doesn't win. Places go to the highest capped scores; winners claim their share.
 *          - Unfilled places, or a contest nobody bought into, return their share to the sponsor.
 *
 *         Fees: `createFeeBps` of a contest's prize and `buyFeeBps` of each buy's HYPE; `creatorShareBps` of both goes to
 *         the coin's creator (claimable), the rest to the fee vault. The owner can change only the fees and that split.
 */
contract Contest is IUnlockCallback, Ownable2Step, ReentrancyGuard {
    uint256 public constant BPS = 10_000;
    uint16 public constant MAX_CREATE_FEE_BPS = 500;
    uint16 public constant MAX_BUY_FEE_BPS = 100;
    uint256 public constant MIN_DURATION = 1 hours;
    uint256 public constant MAX_DURATION = 30 days;
    uint256 public constant MAX_PLACES = 10;
    uint256 public constant CANDIDATES = 30;
    uint256 public constant MAX_LIVE_PER_COIN = 5;
    uint256 public constant MAX_NAME = 48;

    enum State {
        None,
        Running,
        Final
    }

    struct Info {
        address coin;
        address sponsor;
        State state;
        bool official;
        uint32 buyers;
        uint40 startsAt;
        uint40 endsAt;
        uint256 prize;
        uint256 volume; // HYPE spent on counted buys
        uint256 refund; // prize returned to the sponsor (unfilled places)
        uint16[] split; // basis points per place, summing to 10_000
        string name;
    }

    IPoolManager public immutable poolManager;
    address payable public immutable feeVault;
    IHooks public immutable hooks;
    uint24 public immutable poolFee;
    int24 public immutable tickSpacing;

    uint16 public createFeeBps;
    uint16 public buyFeeBps;
    uint16 public creatorShareBps;

    Info[] private _contests;
    mapping(uint256 id => mapping(address => uint256)) public bought;
    mapping(uint256 id => address[]) private _candidates;
    mapping(uint256 id => mapping(address => bool)) private _isCandidate;
    mapping(uint256 id => address[]) private _winners;
    mapping(uint256 id => uint256[]) private _scores;
    mapping(uint256 id => mapping(address => uint256)) public prizeOf;
    mapping(uint256 id => mapping(address => bool)) public prizeClaimed;
    mapping(address coin => uint256[]) private _byCoin;
    mapping(address coin => uint256[]) private _live;
    mapping(address wallet => uint256[]) private _entered;
    mapping(address wallet => uint256) public owed;
    mapping(address wallet => uint256) public earned;

    event ContestCreated(uint256 indexed id, address indexed coin, address indexed sponsor, uint256 prize, uint40 endsAt, uint16[] split, string name);
    event Bought(address indexed coin, address indexed buyer, uint256 hype, uint256 tokens, uint256 fee);
    event Counted(uint256 indexed id, address indexed buyer, uint256 tokens, uint256 total);
    event Finalized(uint256 indexed id, address[] winners, uint256[] scores, uint256 refund);
    event PrizeClaimed(uint256 indexed id, address indexed wallet, uint256 amount);
    event Claimed(address indexed wallet, uint256 amount);
    event SettingsSet(uint16 createFeeBps, uint16 buyFeeBps, uint16 creatorShareBps);

    error InvalidConfig();
    error BadContest();
    error TooManyLive();
    error Expired();
    error Slippage(uint256 out, uint256 minOut);
    error PartialFill();
    error NotOver();
    error AlreadyFinal();
    error NoPrize();
    error Overpaid(uint256 paid, uint256 budget);
    error QuoteResult(uint256 out);
    error NotPoolManager();
    error NothingOwed();
    error TransferFailed();

    struct Job {
        address coin;
        uint256 amountIn;
        address recipient;
        bool quoting;
    }

    constructor(
        address owner_,
        IPoolManager poolManager_,
        address payable feeVault_,
        IHooks hooks_,
        uint24 poolFee_,
        int24 tickSpacing_,
        uint16 createFeeBps_,
        uint16 buyFeeBps_,
        uint16 creatorShareBps_
    ) Ownable(owner_) {
        if (address(poolManager_) == address(0) || feeVault_ == address(0) || tickSpacing_ <= 0) revert InvalidConfig();
        poolManager = poolManager_;
        feeVault = feeVault_;
        hooks = hooks_;
        poolFee = poolFee_;
        tickSpacing = tickSpacing_;
        _set(createFeeBps_, buyFeeBps_, creatorShareBps_);
    }

    receive() external payable {
        if (msg.sender != address(poolManager)) revert TransferFailed();
    }

    // --------------------------------------------------------------- contests

    /// @notice Starts a contest on `coin` now, with the HYPE sent (minus the fee) as its prize.
    function create(address coin, uint256 duration, uint16[] calldata split, string calldata name) external payable nonReentrant returns (uint256 id) {
        if (coin.code.length == 0 || msg.value == 0 || bytes(name).length > MAX_NAME) revert BadContest();
        if (duration < MIN_DURATION || duration > MAX_DURATION || split.length == 0 || split.length > MAX_PLACES) revert BadContest();
        uint256 sum;
        for (uint256 i; i < split.length; ++i) {
            if (split[i] == 0) revert BadContest();
            sum += split[i];
        }
        if (sum != BPS) revert BadContest();
        _prune(coin);
        if (_live[coin].length >= MAX_LIVE_PER_COIN) revert TooManyLive();
        uint256 fee = (msg.value * createFeeBps) / BPS;
        address creator = _creatorOf(coin);
        id = _contests.length;
        _contests.push(
            Info({
                coin: coin,
                sponsor: msg.sender,
                state: State.Running,
                official: creator != address(0) && creator == msg.sender,
                buyers: 0,
                startsAt: uint40(block.timestamp),
                endsAt: uint40(block.timestamp + duration),
                prize: msg.value - fee,
                volume: 0,
                refund: 0,
                split: split,
                name: name
            })
        );
        _byCoin[coin].push(id);
        _live[coin].push(id);
        emit ContestCreated(id, coin, msg.sender, msg.value - fee, uint40(block.timestamp + duration), split, name);
        _takeFee(creator, fee);
    }

    /// @notice Buys `coin` with the HYPE sent (minus a small fee); the tokens go to you and count in every contest
    ///         running on that coin.
    function buy(address coin, uint256 minOut, uint256 deadline) external payable nonReentrant returns (uint256 tokens) {
        if (block.timestamp > deadline) revert Expired();
        if (msg.value == 0 || coin.code.length == 0) revert BadContest();
        uint256 fee = (msg.value * buyFeeBps) / BPS;
        uint256 amountIn = msg.value - fee;
        uint256 before = IERC20(coin).balanceOf(msg.sender);
        (uint256 paid,) = _swap(Job({coin: coin, amountIn: amountIn, recipient: msg.sender, quoting: false}));
        if (paid != amountIn) revert PartialFill();
        tokens = IERC20(coin).balanceOf(msg.sender) - before;
        if (tokens < minOut) revert Slippage(tokens, minOut);
        _takeFee(_creatorOf(coin), fee);
        emit Bought(coin, msg.sender, msg.value, tokens, fee);
        uint256[] storage live = _live[coin];
        for (uint256 i; i < live.length; ++i) {
            uint256 id = live[i];
            Info storage c = _contests[id];
            if (c.state != State.Running || block.timestamp >= c.endsAt) continue;
            _count(id, c, tokens, msg.value);
        }
    }

    /// @notice Settles a contest that has ended (anyone may call): caps each candidate's score at what it still holds
    ///         and awards the places.
    function finalize(uint256 id) external nonReentrant {
        Info storage c = _contests[id];
        if (c.state != State.Running) revert AlreadyFinal();
        if (block.timestamp < c.endsAt) revert NotOver();
        c.state = State.Final;
        uint256 paidOut = _award(id, c, _effective(id, c.coin));
        c.refund = c.prize - paidOut;
        emit Finalized(id, _winners[id], _scores[id], c.refund);
        if (c.refund != 0) _send(c.sponsor, c.refund);
    }

    /// @notice Pays a winner its prize. Anyone may call it; it always pays that wallet.
    function claimPrize(uint256 id, address wallet) external nonReentrant returns (uint256 amount) {
        amount = prizeOf[id][wallet];
        if (amount == 0 || prizeClaimed[id][wallet]) revert NoPrize();
        prizeClaimed[id][wallet] = true;
        _send(wallet, amount);
        emit PrizeClaimed(id, wallet, amount);
    }

    /// @notice Tokens the pool gives right now for `amountIn` HYPE. Always reverts with QuoteResult(out).
    function quote(address coin, uint256 amountIn) external returns (uint256) {
        _swap(Job({coin: coin, amountIn: amountIn, recipient: address(this), quoting: true}));
        return 0; // unreachable
    }

    /// @notice Sends a coin creator their share of fees. Anyone may call it; it always pays that wallet.
    function claim(address wallet) external nonReentrant returns (uint256 amount) {
        amount = owed[wallet];
        if (amount == 0) revert NothingOwed();
        owed[wallet] = 0;
        _send(wallet, amount);
        emit Claimed(wallet, amount);
    }

    // ------------------------------------------------------------------ views

    function contestCount() external view returns (uint256) {
        return _contests.length;
    }

    function getContest(uint256 id) external view returns (Info memory) {
        return _contests[id];
    }

    function getContests(uint256[] calldata ids) external view returns (Info[] memory out) {
        out = new Info[](ids.length);
        for (uint256 i; i < ids.length; ++i) {
            out[i] = _contests[ids[i]];
        }
    }

    function contestsForCoin(address coin) external view returns (uint256[] memory) {
        return _byCoin[coin];
    }

    function contestsEntered(address wallet) external view returns (uint256[] memory) {
        return _entered[wallet];
    }

    /// @notice The current top buyers (unsorted) with what they bought and still hold.
    function standings(uint256 id) external view returns (address[] memory wallets, uint256[] memory boughtAmounts, uint256[] memory held) {
        wallets = _candidates[id];
        boughtAmounts = new uint256[](wallets.length);
        held = new uint256[](wallets.length);
        address coin = _contests[id].coin;
        for (uint256 i; i < wallets.length; ++i) {
            boughtAmounts[i] = bought[id][wallets[i]];
            held[i] = _balanceOf(coin, wallets[i]);
        }
    }

    function winnersOf(uint256 id) external view returns (address[] memory winners, uint256[] memory scores) {
        return (_winners[id], _scores[id]);
    }

    function keyFor(address coin) public view returns (PoolKey memory) {
        return PoolKey({currency0: Currency.wrap(address(0)), currency1: Currency.wrap(coin), fee: poolFee, tickSpacing: tickSpacing, hooks: hooks});
    }

    function setSettings(uint16 createFeeBps_, uint16 buyFeeBps_, uint16 creatorShareBps_) external onlyOwner {
        _set(createFeeBps_, buyFeeBps_, creatorShareBps_);
    }

    // --------------------------------------------------------------- internal

    function _count(uint256 id, Info storage c, uint256 tokens, uint256 hype) private {
        mapping(address => uint256) storage b = bought[id];
        if (b[msg.sender] == 0) {
            c.buyers += 1;
            _entered[msg.sender].push(id);
        }
        uint256 total = b[msg.sender] + tokens;
        b[msg.sender] = total;
        c.volume += hype;
        emit Counted(id, msg.sender, tokens, total);
        if (_isCandidate[id][msg.sender]) return;
        address[] storage cands = _candidates[id];
        if (cands.length < CANDIDATES) {
            cands.push(msg.sender);
            _isCandidate[id][msg.sender] = true;
            return;
        }
        // Replace the smallest candidate if this buyer has now bought more.
        uint256 minI;
        uint256 minV = type(uint256).max;
        for (uint256 i; i < cands.length; ++i) {
            uint256 v = b[cands[i]];
            if (v < minV) {
                minV = v;
                minI = i;
            }
        }
        if (total > minV) {
            _isCandidate[id][cands[minI]] = false;
            cands[minI] = msg.sender;
            _isCandidate[id][msg.sender] = true;
        }
    }

    /// @dev Each candidate's score capped at what it holds now.
    function _effective(uint256 id, address coin) private view returns (uint256[] memory eff) {
        address[] storage cands = _candidates[id];
        eff = new uint256[](cands.length);
        for (uint256 i; i < cands.length; ++i) {
            uint256 b = bought[id][cands[i]];
            uint256 held = _balanceOf(coin, cands[i]);
            eff[i] = held < b ? held : b;
        }
    }

    /// @dev Awards each place to the highest remaining score; returns what was paid out.
    function _award(uint256 id, Info storage c, uint256[] memory eff) private returns (uint256 paidOut) {
        address[] storage cands = _candidates[id];
        for (uint256 p; p < c.split.length; ++p) {
            uint256 best;
            uint256 bestI = type(uint256).max;
            for (uint256 i; i < eff.length; ++i) {
                if (eff[i] > best) {
                    best = eff[i];
                    bestI = i;
                }
            }
            if (bestI == type(uint256).max) break;
            eff[bestI] = 0;
            address w = cands[bestI];
            uint256 amount = (c.prize * c.split[p]) / BPS;
            _winners[id].push(w);
            _scores[id].push(best);
            prizeOf[id][w] = amount;
            paidOut += amount;
        }
    }

    /// @dev Drops ended contests from a coin's live list.
    function _prune(address coin) private {
        uint256[] storage live = _live[coin];
        uint256 i;
        while (i < live.length) {
            if (block.timestamp >= _contests[live[i]].endsAt) {
                live[i] = live[live.length - 1];
                live.pop();
            } else {
                ++i;
            }
        }
    }

    function _set(uint16 createFeeBps_, uint16 buyFeeBps_, uint16 creatorShareBps_) private {
        if (createFeeBps_ > MAX_CREATE_FEE_BPS || buyFeeBps_ > MAX_BUY_FEE_BPS || creatorShareBps_ > BPS) revert InvalidConfig();
        createFeeBps = createFeeBps_;
        buyFeeBps = buyFeeBps_;
        creatorShareBps = creatorShareBps_;
        emit SettingsSet(createFeeBps_, buyFeeBps_, creatorShareBps_);
    }

    function _takeFee(address creator, uint256 fee) private {
        if (fee == 0) return;
        uint256 cut;
        if (creator != address(0)) {
            cut = (fee * creatorShareBps) / BPS;
            owed[creator] += cut;
            earned[creator] += cut;
        }
        if (fee - cut != 0) _send(feeVault, fee - cut);
    }

    function _swap(Job memory job) private returns (uint256 paid, uint256 out) {
        return abi.decode(poolManager.unlock(abi.encode(job)), (uint256, uint256));
    }

    /// @inheritdoc IUnlockCallback
    /// @dev Always a buy (HYPE is currency0).
    function unlockCallback(bytes calldata data) external returns (bytes memory) {
        if (msg.sender != address(poolManager)) revert NotPoolManager();
        Job memory j = abi.decode(data, (Job));
        PoolKey memory key = keyFor(j.coin);
        BalanceDelta delta = poolManager.swap(
            key, SwapParams({zeroForOne: true, amountSpecified: -SafeCast.toInt256(j.amountIn), sqrtPriceLimitX96: TickMath.MIN_SQRT_PRICE + 1}), ""
        );
        int128 inDelta = delta.amount0();
        int128 outDelta = delta.amount1();
        // forge-lint: disable-next-line(unsafe-typecast)
        uint256 paid = inDelta < 0 ? uint256(uint128(-inDelta)) : 0;
        // forge-lint: disable-next-line(unsafe-typecast)
        uint256 out = outDelta > 0 ? uint256(uint128(outDelta)) : 0;
        if (paid > j.amountIn) revert Overpaid(paid, j.amountIn);
        if (j.quoting) revert QuoteResult(out);
        if (paid != 0) poolManager.settle{value: paid}();
        if (out != 0) poolManager.take(key.currency1, j.recipient, out);
        return abi.encode(paid, out);
    }

    function _balanceOf(address coin, address wallet) private view returns (uint256) {
        (bool ok, bytes memory data) = coin.staticcall(abi.encodeCall(IERC20.balanceOf, (wallet)));
        return ok && data.length >= 32 ? abi.decode(data, (uint256)) : 0;
    }

    function _creatorOf(address coin) private view returns (address) {
        try ICreatorToken(coin).creator() returns (address c) {
            return c;
        } catch {
            return address(0);
        }
    }

    function _send(address to, uint256 amount) private {
        (bool ok,) = to.call{value: amount}("");
        if (!ok) revert TransferFailed();
    }
}
