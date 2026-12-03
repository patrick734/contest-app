"use client";

import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { BaseError, ContractFunctionRevertedError, type Address, type PublicClient } from "viem";
import { usePublicClient, useReadContract } from "wagmi";
import { ELYSIUM, IS_LIVE } from "@/config/site";
import { contest } from "./coins";

/** Matches the contract's State enum. */
export const STATE = { None: 0, Running: 1, Final: 2 } as const;

export type ContestInfo = {
  id: bigint;
  coin: Address;
  sponsor: Address;
  state: number;
  official: boolean;
  buyers: number;
  startsAt: number;
  endsAt: number;
  prize: bigint;
  volume: bigint;
  refund: bigint;
  split: number[];
  name: string;
};

const toContest = (id: bigint, x: unknown): ContestInfo => {
  const c = x as Record<string, unknown>;
  return {
    id,
    coin: c.coin as Address,
    sponsor: c.sponsor as Address,
    state: Number(c.state),
    official: Boolean(c.official),
    buyers: Number(c.buyers),
    startsAt: Number(c.startsAt),
    endsAt: Number(c.endsAt),
    prize: c.prize as bigint,
    volume: c.volume as bigint,
    refund: c.refund as bigint,
    split: ((c.split as readonly number[]) ?? []).map(Number),
    name: String(c.name ?? ""),
  };
};

export function useContests(ids: readonly bigint[]) {
  const q = useReadContract({ ...contest, functionName: "getContests", args: [ids as bigint[]], query: { enabled: IS_LIVE && ids.length > 0, refetchInterval: 10_000 } });
  return { contests: ((q.data as unknown[] | undefined) ?? []).map((x, i) => toContest(ids[i], x)), refetch: q.refetch, isLoading: q.isLoading && ids.length > 0 };
}

/** Tokens the pool gives right now for `amountIn` HYPE (the contract's quote reverts with the answer). */
export async function quote(pc: PublicClient, coin: Address, amountIn: bigint): Promise<bigint> {
  try {
    await pc.simulateContract({ ...contest, functionName: "quote", args: [coin, amountIn] });
  } catch (e) {
    const r = e instanceof BaseError ? (e.walk((x) => x instanceof ContractFunctionRevertedError) as ContractFunctionRevertedError | null) : null;
    if (r?.data?.errorName === "QuoteResult") return r.data.args?.[0] as bigint;
    throw e;
  }
  throw new Error("No quote");
}

export function useDebounced<T>(value: T, ms = 350) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

export function useQuote(coin: Address, amountIn: bigint) {
  const pc = usePublicClient({ chainId: ELYSIUM.id });
  const amt = useDebounced(amountIn);
  return useQuery({ queryKey: ["quote", coin, String(amt)], enabled: IS_LIVE && !!pc && amt > 0n, refetchInterval: 8_000, retry: false, queryFn: () => quote(pc!, coin, amt) });
}

/** A running contest's standings: each top buyer's score is what it bought, capped at what it still holds. */
export function useStandings(id: bigint, enabled: boolean) {
  const q = useReadContract({ ...contest, functionName: "standings", args: [id], query: { enabled: IS_LIVE && enabled, refetchInterval: 10_000 } });
  const d = q.data as readonly [readonly Address[], readonly bigint[], readonly bigint[]] | undefined;
  if (!d) return [];
  return d[0].map((w, i) => ({ wallet: w, bought: d[1][i], score: d[2][i] < d[1][i] ? d[2][i] : d[1][i] })).sort((a, b) => (b.score > a.score ? 1 : b.score < a.score ? -1 : 0));
}

export const ordinal = (n: number) => (n === 1 ? "1st" : n === 2 ? "2nd" : n === 3 ? "3rd" : `${n}th`);

/** "3d 4h", "5h 10m", "12m". */
export function span(seconds: number) {
  const s = Math.max(0, seconds);
  if (s >= 86_400) return `${Math.floor(s / 86_400)}d ${Math.floor((s % 86_400) / 3600)}h`;
  if (s >= 3600) return `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`;
  return `${Math.ceil(s / 60)}m`;
}
