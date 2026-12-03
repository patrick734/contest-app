"use client";

import type { Address } from "viem";
import { useAccount, useReadContract } from "wagmi";
import { IS_LIVE } from "@/config/site";
import { contest, useCoin, useNames } from "@/lib/coins";
import { explorerAddress } from "@/lib/chain";
import { amount as fmt, short } from "@/lib/format";
import { useNow } from "@/lib/hooks";
import { STATE, useContests } from "@/lib/contests";
import { ClaimBox } from "./claim-box";
import { CoinArt } from "./coin-art";
import { BuyBox, ContestList, CreateContest } from "./contest-boxes";
import { Stat } from "./ui";

/** A coin's page: buy into its contests, see standings and results, sponsor a new one. */
export function CoinView({ coin }: { coin: Address }) {
  const { address } = useAccount();
  const now = useNow();
  const c = useCoin(coin);
  const ids = useReadContract({ ...contest, functionName: "contestsForCoin", args: [coin], query: { enabled: IS_LIVE, refetchInterval: 12_000 } }).data as
    | readonly bigint[]
    | undefined;
  const { contests, refetch } = useContests([...(ids ?? [])].reverse());
  const running = contests.filter((x) => x.state === STATE.Running && now < x.endsAt);
  const rest = contests.filter((x) => !(x.state === STATE.Running && now < x.endsAt));
  const prizes = contests.reduce((a, x) => a + x.prize, 0n);
  const creatorName = useNames(c.creator ? [c.creator] : [])(c.creator ?? "");
  const mine = !!address && !!c.creator && address.toLowerCase() === c.creator.toLowerCase();
  const dec = c.decimals ?? 18;
  return (
    <div className="space-y-4">
      <div className="panel p-4 sm:p-5">
        <div className="flex flex-wrap items-center gap-4">
          <CoinArt src={c.image} symbol={c.symbol} size={72} />
          <div className="min-w-0 flex-1">
            <span className="label">Contests</span>
            <h1 className="mt-1 break-words text-[24px] font-semibold tracking-tight sm:text-[32px]">
              {c.name ?? "…"} <span className="text-gold">{c.symbol ? `$${c.symbol}` : ""}</span>
            </h1>
            {c.description && <p className="mt-1 line-clamp-2 text-[13.5px] leading-relaxed text-soft">{c.description}</p>}
          </div>
        </div>
        <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          <Stat label="Running now" accent="gold" value={String(running.length)} sub={`${ids?.length ?? 0} contests in all`} />
          <Stat label="Prizes" value={fmt(prizes)} sub="HYPE sponsored" />
          <Stat
            label="Creator"
            value={c.creator ? (creatorName ?? short(c.creator)) : c.loading ? "…" : "none"}
            sub={c.creator ? "earns half of the fees" : "this coin names no creator"}
          />
          <Stat
            label="Coin"
            accent="sea"
            value={short(coin)}
            sub={
              <a href={explorerAddress(coin)} target="_blank" rel="noreferrer" className="hover:text-sea">
                explorer ↗
              </a>
            }
          />
        </div>
      </div>
      <div className="grid gap-4 lg:grid-cols-[1fr_400px]">
        <div className="space-y-4">
          <div className="panel p-4 sm:p-5">
            <span className="label">Contests for this coin</span>
            <div className="mt-3">
              {/* One list, running ones first, so a contest's row stays in place when it ends or settles. */}
              <ContestList contests={[...running, ...rest]} decimals={dec} empty="No contest for this coin yet. Sponsor one." />
            </div>
          </div>
        </div>
        <div className="space-y-4">
          <div className="panel p-4 sm:p-5">
            <BuyBox coin={coin} symbol={c.symbol} decimals={dec} running={running.length} />
          </div>
          <div className="panel p-4 sm:p-5">
            <CreateContest coin={coin} onDone={refetch} />
          </div>
          {c.creator && (
            <div className="panel p-4 sm:p-5">
              <span className="label">{mine ? "Your half of Contest's fees" : "The creator's earnings"}</span>
              <div className="mt-3">
                <ClaimBox creator={c.creator} mine={mine} />
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
