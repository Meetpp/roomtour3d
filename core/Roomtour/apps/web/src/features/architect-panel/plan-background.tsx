import { cn } from "@/lib/utils";

/**
 * Behind the home of the architect: the flat floor plan on one side, and on the other the
 * compass with the path of the sun. The product uses the north of the plan and the address to
 * show how the light falls. It plays once, then it is still (DESIGN.md section 9).
 */

/** Plan metres: x, y, width, depth. */
const ROOMS = [
  [0, 0, 5, 4],
  [5, 0, 3, 4],
  [0, 4, 3, 3.5],
  [3, 4, 2, 3.5],
  [5, 4, 3, 3.5],
] as const;

const SCALE = 40;

/** Each part comes a little after the one before it. */
const after = (step: number) => ({ animationDelay: `calc(var(--duration-base) * ${step})` });

function FlatPlan({ className }: { className: string }) {
  return (
    <svg viewBox="-50 -50 420 400" className={cn("absolute fill-none", className)}>
      <g className="animate-[var(--animate-fade-in)] stroke-muted-foreground/40">
        {ROOMS.map(([x, y, w, d]) => (
          <rect key={`${x}-${y}`} x={x * SCALE} y={y * SCALE} width={w * SCALE} height={d * SCALE} strokeWidth={2} />
        ))}
        {/* Two doors with their swing. */}
        <path d="M200 60 h-32 a32 32 0 0 1 32 -32 M120 160 v32 a32 32 0 0 1 -32 -32" strokeWidth={1.5} />
        {/* The size lines of a drawing. */}
        <path d="M0 -24 h320 M0 -32 v16 M200 -32 v16 M320 -32 v16 M-24 0 v300 M-32 0 h16 M-32 160 h16 M-32 300 h16" />
      </g>
      <g className="animate-[var(--animate-fade-in)] fill-muted-foreground/60 text-xs" style={after(1)}>
        <text x={100} y={-30} textAnchor="middle">5.0 m</text>
        <text x={260} y={-30} textAnchor="middle">3.0 m</text>
      </g>
    </svg>
  );
}

/** Where the sun is, from morning to evening, on the arc from east to west. */
const SUNS: [x: number, y: number, size: number][] = [
  [141, -18, 7], [86, -92, 9], [0, -120, 14], [-86, -92, 9], [-141, -18, 7],
];

function SunCompass({ className }: { className: string }) {
  return (
    <svg viewBox="-190 -190 380 380" className={cn("absolute fill-none", className)}>
      <g className="animate-[var(--animate-fade-in)] stroke-muted-foreground/40">
        <circle r={150} strokeWidth={1.5} />
        <circle r={112} strokeDasharray="2 8" />
        {/* The four directions. */}
        <path d="M0 -162 v24 M0 138 v24 M-162 0 h24 M138 0 h24" strokeWidth={1.5} />
        <path d="M0 -70 L14 0 L0 70 L-14 0 Z M-14 0 h28" />
      </g>
      <g className="animate-[var(--animate-fade-in)] fill-muted-foreground/60 text-sm" style={after(1)} textAnchor="middle">
        <text y={-170}>N</text>
        <text y={182}>S</text>
        <text x={176} y={5}>E</text>
        <text x={-176} y={5}>W</text>
      </g>
      <path d="M150 0 C150 -160 -150 -160 -150 0" className="animate-[var(--animate-fade-in)] stroke-accent/50" strokeWidth={1.5} style={after(2)} />
      {SUNS.map(([x, y, size], index) => (
        <circle
          key={x}
          cx={x}
          cy={y}
          r={size}
          className="animate-[var(--animate-fade-in)] fill-accent/60"
          style={after(index + 3)}
        />
      ))}
    </svg>
  );
}

export function PlanBackground({ className }: { className?: string }) {
  return (
    <div aria-hidden className={cn("blueprint pointer-events-none overflow-hidden", className)}>
      <FlatPlan className="top-24 -left-24 w-80 opacity-40 sm:-left-10 lg:left-64 lg:w-72 lg:opacity-60 xl:w-96" />
      <SunCompass className="top-10 -right-28 w-80 opacity-40 sm:-right-16 lg:-right-12 lg:w-80 lg:opacity-60 xl:right-8 xl:w-96" />
    </div>
  );
}
