import type { Metadata } from "next";
import { Bullets, DocLayout, type DocSection } from "@/components/doc-layout";
import { ELYSIUM, SITE } from "@/config/site";
import { explorerAddress } from "@/lib/chain";

export const metadata: Metadata = { title: `Docs · ${SITE.brand.name}` };

function A({ address }: { address?: string }) {
  if (!address) return <span className="num text-[12px] text-dim">at launch</span>;
  return (
    <a href={explorerAddress(address)} target="_blank" rel="noreferrer" className="num break-all text-[12px] text-sea hover:underline">
      {address} ↗
    </a>
  );
}

export default function Docs() {
  const t = SITE.brand.ticker;
  const sections: DocSection[] = [
    {
      id: "what",
      title: "What Contest does",
      body: (
        <p>
          Contest runs buying contests with HYPE prizes for any coin launched on Montra on Elysium (chain {ELYSIUM.id}). While one runs, buys made through Contest count; the top
          buyers win, counting only what they still hold at the end.
        </p>
      ),
    },
    {
      id: "play",
      title: "Taking part",
      body: (
        <Bullets
          items={[
            <>Open the coin and buy through the Buy box. Every buy counts in all contests running on that coin; the tokens go straight to your wallet.</>,
            <>Keep holding: at the end, your score is what you bought during the contest, capped at what you hold then.</>,
            <>Once a contest ends, anyone presses Settle; winners then claim their prize from the contest&apos;s row.</>,
          ]}
        />
      ),
    },
    {
      id: "sponsor",
      title: "Sponsoring",
      body: (
        <Bullets
          items={[
            <>Pick a prize, how long it runs (1, 3 or 7 days on the site), and how it splits: winner takes all, top 3 or top 5.</>,
            <>The top 30 buyers are tracked; places nobody fills come back to you when it&apos;s settled. A coin can have up to 5 contests running at once.</>,
          ]}
        />
      ),
    },
    {
      id: "token",
      title: `Fees and $${t}`,
      body: (
        <p>
          Contests pay 2% of the prize and buys 0.3% (capped at 5% and 1%). Half goes to the coin&apos;s creator, who can claim it any time; the rest goes to the fee vault, which
          sends it only to the treasury. ${t} is Contest&apos;s token on Montra.
        </p>
      ),
    },
    {
      id: "contracts",
      title: "Contracts & addresses",
      body: (
        <div className="space-y-2">
          {[
            ["Contest", SITE.addresses.contest],
            ["Fee vault", SITE.addresses.feeVault],
            [`$${t} token`, SITE.addresses.token],
          ].map(([k, v]) => (
            <div key={k} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b border-line pb-2">
              <span className="text-text">{k}</span>
              <A address={v || undefined} />
            </div>
          ))}
        </div>
      ),
    },
    {
      id: "devs",
      title: "For developers",
      body: (
        <p>
          <span className="num">create(coin, duration, split, name)</span> (payable; split in basis points), <span className="num">buy(coin, minOut, deadline)</span> (payable),{" "}
          <span className="num">finalize(id)</span>, <span className="num">claimPrize(id, wallet)</span>. Reads: <span className="num">getContest(s)</span>,{" "}
          <span className="num">contestsForCoin</span>, <span className="num">contestsEntered</span>, <span className="num">standings(id)</span>,{" "}
          <span className="num">winnersOf</span>, <span className="num">bought</span>, <span className="num">quote</span>. Events: <span className="num">ContestCreated</span>,{" "}
          <span className="num">Counted</span>, <span className="num">Finalized</span>.
        </p>
      ),
    },
  ];
  return (
    <DocLayout
      label="Docs"
      title={`How ${SITE.brand.name} works`}
      summary={<p>Buying contests with HYPE prizes for any Montra coin: top buyers win, counting only what they still hold.</p>}
      sections={sections}
    />
  );
}
