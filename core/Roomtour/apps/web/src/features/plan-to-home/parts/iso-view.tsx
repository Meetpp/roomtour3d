"use client";

import { cn } from "@/lib/utils";
import { homeBounds, type Home, type Room } from "../sample";

/** Flat isometric projection. Same rooms as the plan, seen from above and aside. */
function project(x: number, y: number, z: number) {
  return {
    x: (x - y) * 0.866,
    y: (x + y) * 0.5 - z,
  };
}

function wallsOf(room: Room, height: number) {
  const { x, y, width, depth } = room;
  const corners = [
    [x, y],
    [x + width, y],
    [x + width, y + depth],
    [x, y + depth],
  ] as const;

  const top = corners.map(([cx, cy]) => project(cx, cy, height));

  // Only the two walls facing the camera are drawn.
  const front = [
    project(x, y + depth, height),
    project(x + width, y + depth, height),
    project(x + width, y + depth, 0),
    project(x, y + depth, 0),
  ];
  const side = [
    project(x + width, y, height),
    project(x + width, y + depth, height),
    project(x + width, y + depth, 0),
    project(x + width, y, 0),
  ];

  return { top, front, side };
}

const points = (pts: { x: number; y: number }[]) =>
  pts.map((p) => `${p.x},${p.y}`).join(" ");

export function IsoView({
  home,
  selectedId,
  onSelect,
  className,
}: {
  home: Home;
  selectedId?: string | null;
  onSelect?: (id: string) => void;
  className?: string;
}) {
  const bounds = homeBounds(home);
  const h = home.wallHeight;

  // Work out the drawing box from the projected corners.
  const all = [
    project(0, 0, h),
    project(bounds.width, 0, h),
    project(bounds.width, bounds.depth, 0),
    project(0, bounds.depth, 0),
    project(bounds.width, 0, 0),
    project(0, 0, 0),
  ];
  const minX = Math.min(...all.map((p) => p.x)) - 60;
  const maxX = Math.max(...all.map((p) => p.x)) + 60;
  const minY = Math.min(...all.map((p) => p.y)) - 60;
  const maxY = Math.max(...all.map((p) => p.y)) + 60;

  // Far rooms first, so near rooms draw over them.
  const ordered = [...home.rooms].sort((a, b) => a.x + a.y - (b.x + b.y));

  return (
    <svg
      viewBox={`${minX} ${minY} ${maxX - minX} ${maxY - minY}`}
      className={cn("h-full w-full", className)}
      role="img"
      aria-label={`Three dimensional view of ${home.name}`}
    >
      {ordered.map((room) => {
        const { top, front, side } = wallsOf(room, h);
        const selected = selectedId === room.id;
        return (
          <g
            key={room.id}
            onClick={onSelect ? () => onSelect(room.id) : undefined}
            className={cn(
              "transition-opacity duration-[var(--duration-fast)] ease-[var(--ease-standard)]",
              onSelect && "cursor-pointer",
              selectedId && !selected && "opacity-40"
            )}
          >
            <polygon
              points={points(front)}
              style={{
                fill: selected ? "var(--accent)" : "var(--surface-2)",
                stroke: "var(--border-strong)",
                strokeWidth: 3,
                opacity: selected ? 0.55 : 1,
              }}
            />
            <polygon
              points={points(side)}
              style={{
                fill: selected ? "var(--accent)" : "var(--surface-1)",
                stroke: "var(--border-strong)",
                strokeWidth: 3,
                opacity: selected ? 0.4 : 1,
              }}
            />
            <polygon
              points={points(top)}
              style={{
                fill: selected ? "var(--accent-muted)" : "var(--surface-3)",
                stroke: selected ? "var(--accent)" : "var(--border-strong)",
                strokeWidth: 3,
              }}
            />
          </g>
        );
      })}
    </svg>
  );
}
