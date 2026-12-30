import { cn } from "@/lib/utils";

// A made-up home for the sign-in page. Metres. Listed back to front, so the walls overlap right.
// The flat plan and the lifted home are drawn from the same numbers.
export const ROOMS = [
  {
    id: "living", kind: "living", x: 0, y: 0, w: 5, d: 4,
    furniture: [
      [1.6, 0.15, 2, 0.45, 12], // TV unit
      [0.25, 0.6, 0.3, 2.4, 24], // sofa back
      [0.55, 0.6, 0.7, 2.4, 11], // sofa seat
      [2.1, 1.3, 1, 1.3, 8], // coffee table
    ],
  },
  {
    id: "bedroom", kind: "sleeping", x: 0, y: 4, w: 4.5, d: 3.5,
    furniture: [
      [2.9, 4.15, 1.35, 0.55, 30], // wardrobe
      [0.2, 4.7, 0.4, 1.8, 20], // headboard
      [0.6, 4.7, 2, 1.8, 10], // bed
    ],
  },
  {
    id: "kitchen", kind: "wet", x: 5, y: 0, w: 3, d: 4,
    furniture: [
      [5.15, 0.15, 2.65, 0.6, 18], // counter
      [5.15, 0.75, 0.6, 2.1, 18],
    ],
  },
  {
    id: "bathroom", kind: "wet", x: 4.5, y: 4, w: 3.5, d: 3.5,
    furniture: [
      [4.7, 4.2, 0.85, 1.8, 11], // bath
      [6.7, 4.15, 0.7, 0.5, 18], // basin
      [6.95, 5.7, 0.55, 0.7, 11], // toilet
    ],
  },
] as const;

export type RoomId = (typeof ROOMS)[number]["id"];

// The same categories as the plan: features/plan-to-home/room-kind.ts.
export const KIND = {
  living: { floor: "fill-accent/25 stroke-accent", top: "fill-accent/50", line: "stroke-accent", chip: "bg-accent-muted text-accent" },
  sleeping: { floor: "fill-accent-2/25 stroke-accent-2", top: "fill-accent-2/50", line: "stroke-accent-2", chip: "bg-accent-2-muted text-accent-2" },
  wet: { floor: "fill-accent-3/25 stroke-accent-3", top: "fill-accent-3/50", line: "stroke-accent-3", chip: "bg-accent-3-muted text-accent-3" },
};

const WALL = 36;
/** How far the home stands above its plan. */
const LIFT = 112;

/** Plan metres to an isometric point. */
function point(x: number, y: number, up = 0) {
  return `${((x - y) * 27.7).toFixed(1)},${((x + y) * 15 - up).toFixed(1)}`;
}

function rect(x: number, y: number, w: number, d: number, up = 0) {
  return [point(x, y, up), point(x + w, y, up), point(x + w, y + d, up), point(x, y + d, up)].join(" ");
}

/** The picture: a flat plan on the ground, and the furnished home that rises out of it. */
export function HomeArt({ active, onActive }: { active: RoomId; onActive: (id: RoomId) => void }) {
  return (
    <svg viewBox="-250 -160 515 430" aria-hidden className="mx-auto max-h-80 w-full max-w-lg">
      {/* The plan: lines only. */}
      <g className="fill-none stroke-border-strong">
        {ROOMS.map(({ id, kind, x, y, w, d, furniture }) => (
          <g key={id} className={cn(active === id && KIND[kind].line)}>
            <polygon points={rect(x, y, w, d)} strokeWidth={2.5} />
            {furniture.map(([fx, fy, fw, fd]) => (
              <polygon key={`${fx}-${fy}`} points={rect(fx, fy, fw, fd)} />
            ))}
          </g>
        ))}
        {/* The two sizes of the plan, outside its front walls. */}
        <path d={`M${point(0, 8.1)} L${point(8, 8.1)} M${point(8.6, 0)} L${point(8.6, 7.5)}`} />
      </g>
      <g className="fill-muted-foreground text-sm" textAnchor="middle">
        <text transform={`translate(${point(4, 9)})`}>8 m</text>
        <text transform={`translate(${point(9.5, 3.75)})`}>7.5 m</text>
      </g>

      {/* The home: it starts flat on the plan and rises once. */}
      <g className="transition-[translate,opacity] duration-(--duration-slower) ease-(--ease-emphasized) starting:translate-y-28 starting:opacity-0">
        <path
          d={[[0, 7.5], [8, 7.5], [8, 0]].map(([x, y]) => `M${point(x, y)} L${point(x, y, LIFT)}`).join(" ")}
          strokeDasharray="3 5"
          className="fill-none stroke-border-strong"
        />
        {ROOMS.map(({ id, kind, x, y, w, d, furniture }) => {
          const [ix, iy] = [w - 0.1, d - 0.1];
          return (
            <g
              key={id}
              onPointerEnter={() => onActive(id)}
              className={cn(
                "cursor-pointer transition-transform duration-(--duration-base) ease-(--ease-emphasized)",
                active === id && "-translate-y-3"
              )}
            >
              <polygon points={rect(x, y, ix, iy, LIFT)} className="fill-surface-1" />
              <polygon points={rect(x, y, ix, iy, LIFT)} className={cn(KIND[kind].floor, active !== id && "opacity-60")} />
              <polygon
                points={[point(x, y, LIFT), point(x + ix, y, LIFT), point(x + ix, y, LIFT + WALL), point(x, y, LIFT + WALL)].join(" ")}
                className="fill-surface-2 stroke-border-strong"
              />
              <polygon
                points={[point(x, y, LIFT), point(x, y + iy, LIFT), point(x, y + iy, LIFT + WALL), point(x, y, LIFT + WALL)].join(" ")}
                className="fill-surface-3 stroke-border-strong"
              />
              {furniture.map(([fx, fy, fw, fd, h]) => {
                const top = rect(fx, fy, fw, fd, LIFT + h);
                return (
                  <g key={`${fx}-${fy}`} className="stroke-border-strong">
                    {/* The two sides that face the reader, then the top. */}
                    <polygon
                      points={[point(fx + fw, fy, LIFT), point(fx + fw, fy + fd, LIFT), point(fx + fw, fy + fd, LIFT + h), point(fx + fw, fy, LIFT + h)].join(" ")}
                      className="fill-surface-2"
                    />
                    <polygon
                      points={[point(fx, fy + fd, LIFT), point(fx + fw, fy + fd, LIFT), point(fx + fw, fy + fd, LIFT + h), point(fx, fy + fd, LIFT + h)].join(" ")}
                      className="fill-surface-3"
                    />
                    <polygon points={top} className="fill-surface-3" />
                    <polygon points={top} className={KIND[kind].top} />
                  </g>
                );
              })}
            </g>
          );
        })}
      </g>
    </svg>
  );
}
