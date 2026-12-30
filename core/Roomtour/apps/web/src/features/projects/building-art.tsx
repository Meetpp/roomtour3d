import type { PlanSummary } from "@/api";

/** The fill of a floor is the colour of the state of its plan. The card says the same in words. */
const FILL: Record<PlanSummary["status"], string> = {
  reading: "fill-accent-3 stroke-accent-3",
  check: "fill-warning stroke-warning",
  ready: "fill-success stroke-success",
  failed: "fill-destructive stroke-destructive",
};
const PLAIN = "fill-surface-3 stroke-border-strong";
const MOST_FLOORS = 6;

const slab = (y: number) => `60,${y} 110,${y + 25} 60,${y + 50} 10,${y + 25}`;

/**
 * A project is a building, and each plan in it is one floor. An empty project is an empty plot.
 * `plans` is null for a role that may not read plans: then it is a plain building.
 */
export function BuildingArt({ plans, className }: { plans: PlanSummary[] | null; className?: string }) {
  const floors = plans ? plans.slice(0, MOST_FLOORS).map((plan) => FILL[plan.status]) : [PLAIN, PLAIN, PLAIN];
  return (
    <svg viewBox="0 0 120 140" aria-hidden className={className}>
      <polygon points="60,72 120,102 60,132 0,102" strokeDasharray="4 4" className="fill-none stroke-border-strong" />
      {floors.map((fill, floor) => {
        const y = 71 - floor * 13;
        return (
          <g key={floor} className={fill}>
            <polygon points={`10,${y + 25} 60,${y + 50} 60,${y + 56} 10,${y + 31}`} className="opacity-60" />
            <polygon points={`110,${y + 25} 60,${y + 50} 60,${y + 56} 110,${y + 31}`} className="opacity-40" />
            <polygon points={slab(y)} className="stroke-background" />
          </g>
        );
      })}
    </svg>
  );
}
