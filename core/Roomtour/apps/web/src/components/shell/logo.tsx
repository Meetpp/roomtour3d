import { cn } from "@/lib/utils";

/**
 * The Room Tour 3D mark, traced from the artwork of the owner. The dark parts use
 * currentColor: dark by day and light at night, as in the two artworks.
 */
export function Logo({ className }: { className?: string }) {
  return (
    <svg
      viewBox="16 34 364 270"
      aria-hidden
      className={cn("h-8 w-auto shrink-0", className)}
      fill="none"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M138 129 198 73l60 56" className="stroke-brand-sand" strokeWidth="10" strokeLinejoin="miter" />
      <path d="M84 230H312A199 199 0 0 1 84 230Z" fill="currentColor" />
      <g className="fill-(--brand-olive) stroke-(--brand-olive)">
        <path d="M96 238H300A199 199 0 0 1 96 238Z" stroke="none" />
        <path d="M131 116V240M265 116V240" strokeWidth="24" />
        <path d="M95 137.5 198 42.5 301 137.5 293 146.3 198 58.6 103 146.3ZM255 70H269V110H255Z" strokeWidth="12" />
      </g>
      <path d="M168 238V185a30 30 0 0 1 60 0V238Z" className="fill-brand-sand" />
      <path d="M175 238V185a23 23 0 0 1 46 0V238Z" fill="currentColor" />
      <path d="M183 238V185a15 15 0 0 1 30 0V238Z" className="fill-brand-sand" />
      <path d="M30 194C62 262 128 289.5 198 289.5S334 262 366 194" stroke="currentColor" strokeWidth="24" />
    </svg>
  );
}

/** The name next to the mark, in the app font. */
export function LogoName({ className }: { className?: string }) {
  return (
    <span className={cn("shrink-0 whitespace-nowrap text-lg leading-none font-semibold tracking-tight", className)}>
      Room Tour 3D
    </span>
  );
}
