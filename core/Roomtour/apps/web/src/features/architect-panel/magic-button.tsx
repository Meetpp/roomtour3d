import type { CSSProperties } from "react";
import { Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";

/** Where each spark lands, from the middle of the button, and its size. In px. */
const SPARKS: [x: number, y: number, size: number][] = [
  [-78, -44, 14], [-44, -66, 10], [-8, -54, 18], [34, -70, 12], [72, -46, 16],
  [84, 38, 12], [46, 62, 16], [6, 52, 10], [-36, 66, 14], [-82, 34, 10],
];

/** Stars that light up on the edge of the button while the plan is sent, in % of the button. */
const TWINKLES: [left: number, top: number, size: number][] = [
  [4, 6, 14], [30, 98, 10], [58, 0, 12], [82, 96, 14], [98, 18, 10],
];

function Star({ size, className, style }: { size: number; className: string; style: CSSProperties }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} className={className} style={style}>
      <path d="M12 0c1 8 4 11 12 12-8 1-11 4-12 12-1-8-4-11-12-12 8-1 11-4 12-12Z" fill="currentColor" />
    </svg>
  );
}

/**
 * The main action of the home of the architect. When the plan is on its way, one burst of sparks
 * leaves the button, and small stars show that it still works. The label says the same in words.
 */
export function MagicButton({ sending, label, sendingLabel }: { sending: boolean; label: string; sendingLabel: string }) {
  return (
    <span className="relative isolate shrink-0">
      <Button
        type="submit"
        disabled={sending}
        className="h-12 gap-2 rounded-full px-4 disabled:opacity-100 sm:px-5"
      >
        <Sparkles aria-hidden className="animate-pulse" />
        <span role="status">{sending ? sendingLabel : label}</span>
      </Button>
      {sending && (
        <span aria-hidden className="pointer-events-none absolute inset-0 motion-reduce:hidden">
          {SPARKS.map(([x, y, size], index) => (
            <Star
              key={`spark-${index}`}
              size={size}
              className={`absolute top-1/2 left-1/2 -z-10 -mt-2 -ml-2 animate-[var(--animate-spark)] ${index % 2 ? "text-foreground" : "text-accent"}`}
              style={{ "--spark-x": `${x}px`, "--spark-y": `${y}px` } as CSSProperties}
            />
          ))}
          {TWINKLES.map(([left, top, size], index) => (
            <Star
              key={`twinkle-${index}`}
              size={size}
              className="absolute -mt-1.5 -ml-1.5 animate-[var(--animate-twinkle)] text-accent"
              style={{ left: `${left}%`, top: `${top}%`, animationDelay: `calc(var(--duration-base) * ${index + 1})` }}
            />
          ))}
        </span>
      )}
    </span>
  );
}
