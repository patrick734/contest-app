# Contest ($WIN)

Buying contests with HYPE prizes for any coin launched on Montra on **Elysium mainnet** (chain 99901). While a contest
runs, buys made through Contest count. At the end, the top buyers win, counting only what they still hold, so buying
and dumping doesn't win.

| Folder | What's in it |
|---|---|
| `contracts/` | Foundry: `Contest` (contests plus a buy router), `ContestFeeVault`, tests (incl. a fuzz test and a fork test on $ROOM), deploy and verify scripts |
| `web/` | Next.js site: buy box (live quote, slippage), contests per coin with live standings, settle and claim, sponsor a contest, latest contests, your contests, creator fee claims, docs |
| `brand/` | Token image, X profile picture and banner |

## The contract

- **Sponsor.** `create(coin, duration, split, name)` is payable.
  - The prize is what you send, minus `createFeeBps`.
  - It runs for 1 hour to 30 days, with 1 to 10 places. `split` is in basis points and must sum to 10,000.
  - A coin can have up to 5 contests running at once.
- **Buy.** `buy(coin, minOut, deadline)` (payable) swaps through the coin's Montra pool, and the tokens go straight to
  the buyer.
  - Each buy counts the tokens bought in every running contest on that coin.
  - The top 30 buyers per contest are tracked as candidates.
- **Settle.** `finalize(id)` can be called by anyone after the end.
  - Each candidate's score is `min(tokens bought during the contest, tokens held now)`.
  - Places go to the highest scores, and unfilled places are refunded to the sponsor.
  - `claimPrize(id, wallet)` pays a winner; anyone can trigger it.
- **Fees.** `createFeeBps` (2%, capped at 5%) on prizes and `buyFeeBps` (0.3%, capped at 1%) on buys. Half goes to the
  coin's creator (claimable) and the rest to the fee vault.
- **Reading.** `getContest(s)`, `contestsForCoin`, `contestsEntered`, `standings(id)` (candidates with bought and held),
  `winnersOf`, `bought`, and `quote` (reverts `QuoteResult`); events `ContestCreated`, `Counted`, `Finalized`.
- **Owner:** can change only the fees and the creator's share.

## Tests

```bash
cd contracts && npm install && forge test        # 7 tests incl. a fuzz test: prizes paid plus the refund always equal the prize
ELYSIUM_RPC_URL=https://rpc.elysium.kinetiq.xyz forge test --match-contract ContestFork -vv   # real $ROOM
cd ../web && npm install && npm run typecheck && npm run build
```

On the fork, $ROOM's real creator ran an official 1 HYPE contest. Two buyers bought 11.3M and 21.9M $ROOM through the
router, and the bigger buyer won and claimed 70% of the 0.98 HYPE prize.

The site was also tested end to end on a fork with $ROOM, using browser wallets:
- a sponsor started a top-3 contest (0.49 / 0.294 / 0.196 HYPE);
- two buyers bought through the site, and the buy box showed it counts in 1 running contest;
- a third wallet bought the most (40.96M) and then sold 90%, so the standings showed it at 4.1M;
- after the end, settling ranked the honest buyers 1st and 2nd and the dumper 3rd, and the winner claimed 0.49 HYPE;
- no page errors, and no horizontal overflow on a phone.

## Launch runbook

1. **Deploy** from a fresh wallet: `forge script script/Deploy.s.sol --rpc-url https://rpc.elysium.kinetiq.xyz --broadcast --account <keystore>`.
   Optional env: `OWNER`, `TREASURY`, `CREATE_FEE_BPS`, `BUY_FEE_BPS`, `CREATOR_SHARE_BPS`. The pool settings default to Montra's.
2. **Verify**: `OWNER=0x… ./script/verify.sh <vault> <contest>`.
3. **Fill in `web/src/config/site.ts`** (`contest`, `feeVault`, `deployBlock`) and put the site on Vercel (root `web`).
4. **Before launching $WIN**: `python3 tools/launch-check.py bots` from the Flip repo; afterwards its `report` command.
5. **After $WIN launches**: set `addresses.token`. A small official contest for $WIN, from the launching wallet, is a
   good first example.
