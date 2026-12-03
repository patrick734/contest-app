"use client";

import { useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";
import { parseEther, type Address } from "viem";
import { useAccount, useBalance, usePublicClient, useReadContract, useWriteContract } from "wagmi";
import { ELYSIUM, IS_LIVE, SITE } from "@/config/site";
import { contest, lastIds, useNames, useTickers } from "@/lib/coins";
import { explorerAddress, explorerTx } from "@/lib/chain";
import { amount as fmt, short } from "@/lib/format";
import { confirmed, explain, useNow, useReadyWallet } from "@/lib/hooks";
import { STATE, ordinal, span, useContests, useQuote, useStandings, type ContestInfo } from "@/lib/contests";
import { ClaimBox } from "./claim-box";
import { Section } from "./ui";

type Msg = { text: string; tx?: string } | null;
const chip = (on: boolean) => `chip ${on ? "border-gold/60 text-gold" : "text-muted"}`;
const parse = (v: string) => {
  try {
    return v ? parseEther(v) : 0n;
  } catch {
    return 0n;
  }
};

function useSend() {
  const qc = useQueryClient();
  const pc = usePublicClient({ chainId: ELYSIUM.id });
  const { ensure } = useReadyWallet();
  const { writeContractAsync } = useWriteContract();
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<Msg>(null);
  const run = async (write: (w: typeof writeContractAsync) => Promise<`0x${string}`>, done: string) => {
    setMsg(null);
    try {
      setBusy("Preparing…");
      await ensure();
      setBusy("Confirm in your wallet…");
      const hash = await write(writeContractAsync);
      setBusy("Confirming…");
      await confirmed(pc!, hash);
      setMsg({ text: done, tx: hash });
      await qc.invalidateQueries();
      return true;
    } catch (e) {
      setMsg({ text: explain(e) });
      return false;
    } finally {
      setBusy(null);
    }
  };
  return { busy, msg, run };
}

function Note({ msg }: { msg: Msg }) {
  if (!msg) return null;
  return (
    <p className="num text-[12px] text-soft">
      {msg.text}{" "}
      {msg.tx && (
        <a href={explorerTx(msg.tx)} target="_blank" rel="noreferrer" className="text-sea hover:underline">
          tx ↗
        </a>
      )}
    </p>
  );
}

/** Buy a coin through Contest so it counts in every contest running on it. */
export function BuyBox({ coin, symbol, decimals = 18, running }: { coin: Address; symbol?: string; decimals?: number; running: number }) {
  const { address } = useAccount();
  const [v, setV] = useState<string>(SITE.buyAmounts[1]);
  const [slip, setSlip] = useState<number>(SITE.slippages[1]);
  const { busy, msg, run } = useSend();
  const feeBps = (useReadContract({ ...contest, functionName: "buyFeeBps", query: { enabled: IS_LIVE } }).data as number | undefined) ?? 0;
  const hype = useBalance({ address, chainId: ELYSIUM.id, query: { enabled: !!address, refetchInterval: 10_000 } }).data?.value;
  const value = parse(v);
  const amountIn = value - (value * BigInt(feeBps)) / 10_000n;
  const q = useQuote(coin, amountIn);
  const minOut = q.data != null ? (q.data * BigInt(100 - slip)) / 100n : undefined;
  const sym = symbol ? `$${symbol}` : "tokens";
  return (
    <div className="space-y-3">
      <span className="label">
        Buy {sym}
        {running ? ` · counts in ${running} running contest${running === 1 ? "" : "s"}` : ""}
      </span>
      <div>
        <div className="flex items-center justify-between">
          <span className="label">Spend (HYPE)</span>
          <span className="num text-[11px] text-muted">{hype != null ? `you hold ${fmt(hype)}` : ""}</span>
        </div>
        <input
          value={v}
          onChange={(e) => setV(e.target.value.replace(/[^0-9.]/g, ""))}
          inputMode="decimal"
          aria-label="buy amount"
          className="num mt-2 h-11 w-full border border-line bg-panel-2 px-3 text-[15px] outline-none focus:border-gold/60"
        />
        <div className="mt-2 flex flex-wrap gap-1.5">
          {SITE.buyAmounts.map((a) => (
            <button key={a} onClick={() => setV(a)} className={chip(v === a)}>
              {a}
            </button>
          ))}
        </div>
      </div>
      <div className="num border border-line bg-panel-2 px-3.5 py-3 text-[12.5px] leading-relaxed">
        <div className="flex justify-between">
          <span className="text-muted">You get about</span>
          <b className="text-gold">{q.isError ? "no Montra pool" : q.data != null ? `${fmt(q.data, decimals)} ${sym}` : value > 0n ? "…" : "—"}</b>
        </div>
        <div className="flex justify-between">
          <span className="text-muted">At least, with {slip}% slippage</span>
          <span className="text-soft">{minOut != null ? fmt(minOut, decimals) : "—"}</span>
        </div>
        <div className="mt-1 text-[11px] text-dim">
          Contest&apos;s {feeBps / 100}% (half to the coin&apos;s creator) and the pool&apos;s fee. Keep holding: scores are capped at what you hold at the end.
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="label">Slippage</span>
        {SITE.slippages.map((s) => (
          <button key={s} onClick={() => setSlip(s)} className={chip(slip === s)}>
            {s}%
          </button>
        ))}
      </div>
      <button
        onClick={() =>
          void run(
            (w) => w({ ...contest, functionName: "buy", args: [coin, minOut ?? 0n, BigInt(Math.floor(Date.now() / 1000) + SITE.deadlineSeconds)], value }),
            `Bought about ${fmt(q.data ?? 0n, decimals)} ${sym}${running ? "; it counts in the running contests" : ""}.`,
          )
        }
        disabled={!IS_LIVE || !!busy || value === 0n || minOut == null || (hype != null && value > hype)}
        className="btn btn-gold h-12 w-full"
      >
        {busy ?? (!IS_LIVE ? "Opens at launch" : `Buy ${v || "0"} HYPE`)}
      </button>
      <Note msg={msg} />
    </div>
  );
}

/** Start a contest on a coin. */
export function CreateContest({ coin, onDone }: { coin: Address; onDone?: () => unknown }) {
  const { address } = useAccount();
  const [prize, setPrize] = useState<string>(SITE.prizes[1]);
  const [dur, setDur] = useState<number>(SITE.durations[1][1]);
  const [split, setSplit] = useState<number>(1);
  const [name, setName] = useState("");
  const { busy, msg, run } = useSend();
  const feeBps = (useReadContract({ ...contest, functionName: "createFeeBps", query: { enabled: IS_LIVE } }).data as number | undefined) ?? 0;
  const hype = useBalance({ address, chainId: ELYSIUM.id, query: { enabled: !!address, refetchInterval: 10_000 } }).data?.value;
  const value = parse(prize);
  const net = value - (value * BigInt(feeBps)) / 10_000n;
  const parts = SITE.splits[split][1] as readonly number[];
  return (
    <div className="space-y-3">
      <span className="label">Sponsor a buying contest</span>
      <div>
        <span className="label">Prize (HYPE)</span>
        <input
          value={prize}
          onChange={(e) => setPrize(e.target.value.replace(/[^0-9.]/g, ""))}
          inputMode="decimal"
          aria-label="prize"
          className="num mt-2 h-11 w-full border border-line bg-panel-2 px-3 text-[15px] outline-none focus:border-gold/60"
        />
        <div className="mt-2 flex flex-wrap gap-1.5">
          {SITE.prizes.map((p) => (
            <button key={p} onClick={() => setPrize(p)} className={chip(prize === p)}>
              {p}
            </button>
          ))}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="label w-14">Runs</span>
        {SITE.durations.map(([l, s]) => (
          <button key={s} onClick={() => setDur(s)} className={chip(dur === s)}>
            {l}
          </button>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="label w-14">Places</span>
        {SITE.splits.map(([l], i) => (
          <button key={l} onClick={() => setSplit(i)} className={chip(split === i)}>
            {l}
          </button>
        ))}
      </div>
      <input
        value={name}
        onChange={(e) => setName(e.target.value.slice(0, 48))}
        aria-label="contest name"
        placeholder="Name, e.g. Launch week"
        className="h-10 w-full border border-line bg-panel-2 px-3 text-[13.5px] outline-none focus:border-gold/60"
      />
      <div className="num border border-line bg-panel-2 px-3.5 py-3 text-[12.5px] leading-relaxed">
        {parts.map((bps, i) => (
          <div key={i} className="flex justify-between">
            <span className="text-muted">{ordinal(i + 1)} place</span>
            <span className={i === 0 ? "text-gold" : "text-soft"}>{fmt((net * BigInt(bps)) / 10_000n)} HYPE</span>
          </div>
        ))}
        <div className="mt-1 text-[11px] text-dim">{feeBps / 100}% fee, half to the coin&apos;s creator. Places nobody fills come back to you.</div>
      </div>
      <button
        onClick={() =>
          void run(
            (w) => w({ ...contest, functionName: "create", args: [coin, BigInt(dur), [...parts], name.trim()], value }),
            "Contest started. Buys through Contest count from now.",
          ).then((ok) => ok && onDone?.())
        }
        disabled={!IS_LIVE || !!busy || value === 0n || (hype != null && value > hype)}
        className="btn btn-gold h-12 w-full"
      >
        {busy ?? (!IS_LIVE ? "Opens at launch" : `Start contest · ${prize || "0"} HYPE`)}
      </button>
      <Note msg={msg} />
    </div>
  );
}

function ContestRow({ c, showCoin, decimals = 18 }: { c: ContestInfo; showCoin: boolean; decimals?: number }) {
  const { address } = useAccount();
  const now = useNow();
  const { busy, msg, run } = useSend();
  const tickers = useTickers(showCoin ? [c.coin] : []);
  const running = c.state === STATE.Running && now < c.endsAt;
  const ended = c.state === STATE.Running && now >= c.endsAt;
  const final = c.state === STATE.Final;
  const standings = useStandings(c.id, running || ended).slice(0, SITE.standingsShown);
  const winners = useReadContract({ ...contest, functionName: "winnersOf", args: [c.id], query: { enabled: IS_LIVE && final } }).data as
    | readonly [readonly Address[], readonly bigint[]]
    | undefined;
  const mine = useReadContract({ ...contest, functionName: "prizeOf", args: [c.id, address!], query: { enabled: IS_LIVE && final && !!address } }).data as bigint | undefined;
  const claimed = useReadContract({ ...contest, functionName: "prizeClaimed", args: [c.id, address!], query: { enabled: IS_LIVE && final && !!address } }).data as
    | boolean
    | undefined;
  const people = final ? [...(winners?.[0] ?? [])] : standings.map((s) => s.wallet);
  const names = useNames([c.sponsor, ...people]);
  const me = address?.toLowerCase();
  return (
    <div data-contest={String(c.id)} className="num space-y-2 py-3 text-[12.5px]">
      <div className="grid gap-2 sm:grid-cols-[1.3fr_1.2fr_1fr] sm:items-center">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold text-gold">
              Contest #{String(c.id)}
              {c.name ? ` · ${c.name}` : ""}
            </span>
            {c.official && <span className="chip border-sea/50 text-sea">official</span>}
          </div>
          <div className="text-[11.5px] text-muted">
            {showCoin && (
              <>
                <Link href={`/coin/${c.coin}`} className="text-soft hover:text-sea">
                  {tickers(c.coin) ?? short(c.coin)}
                </Link>
                {" · "}
              </>
            )}
            sponsored by {me === c.sponsor.toLowerCase() ? "you" : (names(c.sponsor) ?? short(c.sponsor))}
          </div>
        </div>
        <div className="text-soft">
          {fmt(c.prize)} HYPE · {c.split.length} place{c.split.length === 1 ? "" : "s"}
          <div className="text-[11.5px] text-muted">
            {c.buyers} buyer{c.buyers === 1 ? "" : "s"} · {fmt(c.volume)} HYPE bought
          </div>
        </div>
        <div className={`text-[11.5px] ${running ? "text-gold" : ended ? "text-amber" : "text-muted"}`}>
          {running ? `Running · ${span(c.endsAt - now)} left` : ended ? "Ended · ready to settle" : "Settled"}
        </div>
      </div>
      {(running || ended) && standings.length > 0 && (
        <div className="border-l-2 border-line pl-3 text-[11.5px]">
          {standings.map((s, i) => (
            <div key={s.wallet} className="flex justify-between gap-3">
              <span className={i < c.split.length ? "text-soft" : "text-dim"}>
                {i + 1}. {s.wallet.toLowerCase() === me ? "you" : (names(s.wallet) ?? short(s.wallet))}
              </span>
              <span className="text-muted">
                {fmt(s.score, decimals)}
                {s.score < s.bought ? ` (bought ${fmt(s.bought, decimals)}, sold some)` : ""}
              </span>
            </div>
          ))}
        </div>
      )}
      {final && winners && winners[0].length > 0 && (
        <div className="text-[11.5px] text-muted">
          {winners[0].map((w, i) => (
            <span key={w}>
              {i > 0 && " · "}
              {ordinal(i + 1)}{" "}
              <a href={explorerAddress(w)} target="_blank" rel="noreferrer" className={w.toLowerCase() === me ? "text-gold" : "text-soft hover:text-sea"}>
                {w.toLowerCase() === me ? "you" : (names(w) ?? short(w))}
              </a>{" "}
              {fmt((c.prize * BigInt(c.split[i])) / 10_000n)} HYPE
            </span>
          ))}
          {c.refund > 0n && ` · ${fmt(c.refund)} HYPE back to the sponsor`}
        </div>
      )}
      <div className="flex flex-wrap gap-1.5">
        {ended && (
          <button
            onClick={() => void run((w) => w({ ...contest, functionName: "finalize", args: [c.id] }), "Settled. Winners can claim their prizes.")}
            disabled={!!busy || !address}
            className="btn btn-gold h-9 px-3 text-[11px]"
          >
            {busy ?? "Settle the results"}
          </button>
        )}
        {final && !!mine && mine > 0n && !claimed && (
          <button
            onClick={() => void run((w) => w({ ...contest, functionName: "claimPrize", args: [c.id, address!] }), `Claimed ${fmt(mine)} HYPE.`)}
            disabled={!!busy}
            className="btn btn-gold h-9 px-3 text-[11px]"
          >
            {busy ?? `Claim ${fmt(mine)} HYPE`}
          </button>
        )}
      </div>
      <Note msg={msg} />
    </div>
  );
}

export function ContestList({ contests, showCoin = false, decimals, empty }: { contests: readonly ContestInfo[]; showCoin?: boolean; decimals?: number; empty: string }) {
  if (!contests.length) return <p className="text-[13px] text-muted">{empty}</p>;
  return (
    <div className="divide-y divide-line border-y border-line">
      {contests.map((c) => (
        <ContestRow key={String(c.id)} c={c} showCoin={showCoin} decimals={decimals} />
      ))}
    </div>
  );
}

export function LatestContests({ index }: { index: string }) {
  const count = useReadContract({ ...contest, functionName: "contestCount", query: { enabled: IS_LIVE, refetchInterval: 12_000 } }).data as bigint | undefined;
  const { contests, isLoading } = useContests(lastIds(count, SITE.contestsShown));
  return (
    <Section id="contests" index={index} title="Latest contests" right={<span className="num text-[11.5px] text-muted">{String(count ?? 0n)} in all</span>}>
      <ContestList
        contests={contests}
        showCoin
        empty={!IS_LIVE ? "Contests appear here once Contest is live." : isLoading ? "Loading…" : "No contests yet. Open a coin to sponsor the first one."}
      />
    </Section>
  );
}

export function MyContests({ index }: { index: string }) {
  const { address } = useAccount();
  const ids =
    (useReadContract({ ...contest, functionName: "contestsEntered", args: [address!], query: { enabled: IS_LIVE && !!address, refetchInterval: 12_000 } }).data as
      | readonly bigint[]
      | undefined) ?? [];
  const { contests } = useContests([...ids].reverse());
  return (
    <Section id="mine" index={index} title="My contests">
      {!address ? (
        <p className="text-[13px] text-muted">Connect your wallet to see the contests you&apos;re in.</p>
      ) : (
        <div className="grid gap-5 lg:grid-cols-[1fr_320px]">
          <ContestList contests={contests} showCoin empty="You haven't bought into a contest yet." />
          <div>
            <span className="label">If you launched a coin: your half of Contest&apos;s fees on it</span>
            <div className="mt-3">
              <ClaimBox creator={address} mine />
            </div>
          </div>
        </div>
      )}
    </Section>
  );
}
