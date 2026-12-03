import { SITE } from "@/config/site";

/** The Contest mark: a trophy cup (amber) with a star (blue). Drawn on a 64 grid. */
export const CUP = "M18 8h28v4h10v6c0 8-5 13-12 14-2 6-6 9-9 10v6h8v6H21v-6h8v-6c-3-1-7-4-9-10C13 31 8 26 8 18v-6h10zm-4 10c0 4 2 7 5 8-1-3-1-5-1-8zm32 0c0 3 0 5-1 8 3-1 5-4 5-8z";
export const STAR = "M32 13l2.6 5.3 5.9.9-4.3 4.1 1 5.8L32 26.4l-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z";

export function LogoMark({ size = 32, glow = false }: { size?: number; glow?: boolean }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" fill="none" aria-hidden="true" style={glow ? { filter: "drop-shadow(0 0 10px rgba(252,211,77,0.45))" } : undefined}>
      <path d={CUP} fill="#FCD34D" />
      <path d={STAR} fill="#60A5FA" />
    </svg>
  );
}

/** The brand name as a logo, in amber. */
export function Wordmark({ className = "" }: { className?: string }) {
  return <span className={`font-semibold tracking-tight text-gold ${className}`}>{SITE.brand.name}</span>;
}
