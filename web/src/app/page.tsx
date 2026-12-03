import { LatestContests, MyContests } from "@/components/contest-boxes";
import { Contracts } from "@/components/contracts";
import { Footer } from "@/components/footer";
import { Header } from "@/components/header";
import { Lookup } from "@/components/lookup";

export default function Home() {
  return (
    <div id="top">
      <Header />
      <main className="mx-auto max-w-[1240px] space-y-4 px-4 pb-16 sm:px-6">
        <div className="py-8 sm:py-12">
          <span className="label !text-sea">Buying contests on Elysium mainnet</span>
          <h1 className="mt-3 max-w-[900px] text-[32px] font-semibold leading-[1.08] tracking-tight sm:text-[48px]">
            Buy. Hold. <span className="text-gold">Win the prize.</span>
          </h1>
          <p className="mt-4 max-w-[720px] text-[15px] leading-relaxed text-soft">
            Teams and fans sponsor HYPE prizes for any coin launched on Montra. While a contest runs, buys made through Contest count; at the end, the top buyers win, counting only
            what they still hold. Buying and dumping doesn&apos;t win.
          </p>
        </div>
        <Lookup />
        <LatestContests index="02" />
        <MyContests index="03" />
        <Contracts />
      </main>
      <Footer />
    </div>
  );
}
