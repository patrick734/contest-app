/**
 * Every setting for the Contest site lives here. Until Contest's address is set, the site shows its pre-launch state.
 */

export const SITE = {
  brand: {
    name: "Contest",
    ticker: "WIN",
    tagline: "Buying contests with HYPE prizes for any Montra coin on Elysium. Buy through Contest while one runs; the top holders of what they bought win.",
  },

  /** On-chain addresses on Elysium mainnet (chain 99901). Empty = not deployed yet. */
  addresses: {
    contest: "0x1F5BE0402eF2B1Bc9D8D54f3E6f79470149D25F2" as `0x${string}` | "",
    feeVault: "0xD4DB914511386f6f5c87ba0a582AF7C94D37416F" as `0x${string}` | "",
    /** The $WIN token, once launched on Montra. */
    token: "0x1c046e3e1484C02fb444BfEBA1836c4bccA5FBaf" as `0x${string}` | "",
  },
  /** Block Contest was deployed at. */
  deployBlock: 16239425,

  /** ElyNames on Elysium, for showing names next to wallets. */
  elyNames: {
    resolver: "0xa4E247B5ACE7c8dCD0215018B296e6FBE2AD0B25" as `0x${string}`,
    reverse: "0xCa82F7456C08E7412F5F861D1eBA488428D9f283" as `0x${string}`,
  },

  /** How ipfs:// links (coin metadata and images) are fetched. */
  ipfsGateway: "https://ipfs.io/ipfs/",
  /** Quick picks for a contest's prize, in HYPE. */
  prizes: ["0.5", "1", "5", "10"],
  /** How long a contest runs: [label, seconds]. */
  durations: [
    ["1 day", 86_400],
    ["3 days", 259_200],
    ["7 days", 604_800],
  ] as const,
  /** How the prize splits between places, in basis points: [label, split]. */
  splits: [
    ["Winner takes all", [10_000]],
    ["Top 3", [5000, 3000, 2000]],
    ["Top 5", [3500, 2500, 2000, 1200, 800]],
  ] as const,
  /** Quick picks for buying, in HYPE. */
  buyAmounts: ["0.1", "0.5", "1", "5"],
  /** Slippage choices for buys, in percent. */
  slippages: [1, 3, 5, 10],
  /** How long a buy may wait to confirm before it's refused, in seconds. */
  deadlineSeconds: 300,
  /** How many standings rows to show for a running contest. */
  standingsShown: 10,
  /** How many of the newest contests the home page lists. */
  contestsShown: 40,

  links: {
    /** The site's own address: share cards and links on X point here. NEXT_PUBLIC_SITE_URL overrides it. */
    site: process.env.NEXT_PUBLIC_SITE_URL || "https://contest.example",
    montraTrade: "https://montramarkets.xyz",
    x: "",
    telegram: "",
  },
} as const;

/** Elysium mainnet (Kinetiq's Hyperliquid L2). */
export const ELYSIUM = {
  id: 99901,
  name: "Elysium",
  rpc: process.env.NEXT_PUBLIC_ELYSIUM_RPC_URL || "https://rpc.elysium.kinetiq.xyz",
  explorer: "https://elysium.kinetiq.xyz/explorer",
  multicall3: "0xcA11bde05977b3631167028862bE2a173976CA11" as `0x${string}`,
} as const;

/** Live once Contest's address is set. */
export const IS_LIVE = Boolean(SITE.addresses.contest);
