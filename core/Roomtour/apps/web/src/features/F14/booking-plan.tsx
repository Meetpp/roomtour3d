"use client";

import type { PlanHome, PlanOpening, PlanRoom } from "@/api";
import { KIND_VAR, roomKind, type RoomKind } from "../plan-to-home/room-kind";
import { boxOf, lengthText } from "../plan-to-home/plan-home";
import { isRectangle } from "./record";
import { t } from "@/messages";

type Point = [number, number];

/** The plan knows what most rooms are for. The name decides only for the others. */
const KIND: Partial<Record<PlanRoom["type"], RoomKind>> = {
  living: "living", dining: "living", mainBedroom: "sleeping", bedroom: "sleeping", kitchen: "wet", toilet: "wet",
};

const PAD = 0.4;
const WALL = 0.14;

/** The wall under an opening: its direction, and the side where the room is. */
function wallOf(rooms: PlanRoom[], { x, y }: PlanOpening): { along: Point; inside: Point } | null {
  let best: { far: number; along: Point; inside: Point } | null = null;
  for (const { corners } of rooms) {
    corners.forEach(([x1, y1], n) => {
      const [x2, y2] = corners[(n + 1) % corners.length];
      const length = Math.hypot(x2 - x1, y2 - y1);
      if (length < 0.01) return;
      const along: Point = [(x2 - x1) / length, (y2 - y1) / length];
      const at = Math.min(Math.max((x - x1) * along[0] + (y - y1) * along[1], 0), length);
      const far = Math.hypot(x1 + along[0] * at - x, y1 + along[1] * at - y);
      if (best && far >= best.far - 0.001) return;
      const middle = corners.reduce(([a, b], [c, d]) => [a + c / corners.length, b + d / corners.length], [0, 0]);
      const side = (middle[0] - x) * -along[1] + (middle[1] - y) * along[0] < 0 ? -1 : 1;
      best = { far, along, inside: [-along[1] * side, along[0] * side] };
    });
  }
  return best;
}

/** The agreed plan with its names and sizes. It draws the copy in the record, in metres. */
export function BookingPlan({ home, mirrored, label }: { home: PlanHome; mirrored: boolean; label: string }) {
  const xs = home.rooms.flatMap((room) => room.corners.map(([x]) => x));
  const ys = home.rooms.flatMap((room) => room.corners.map(([, y]) => y));
  const [left, right, top, bottom] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  // The texts stay readable, because only the points turn around.
  const flip = (x: number) => (mirrored ? left + right - x : x);
  const rooms = home.rooms.map((room) => ({
    ...room,
    corners: room.corners.map(([x, y]): Point => [flip(x), y]),
  }));
  const openings = home.openings.map((opening) => ({ ...opening, x: flip(opening.x) }));

  return (
    <svg
      viewBox={`${left - PAD} ${top - PAD} ${right - left + PAD * 2} ${bottom - top + PAD * 2}`}
      role="img"
      aria-label={label}
      className="h-full w-full"
    >
      {rooms.map((room) => {
        const colour = KIND_VAR[KIND[room.type] ?? roomKind(room)];
        return (
          <polygon
            key={room.id}
            points={room.corners.map((corner) => corner.join(",")).join(" ")}
            fill={colour}
            fillOpacity={0.16}
            stroke="var(--foreground)"
            strokeWidth={WALL}
            strokeLinejoin="round"
          />
        );
      })}
      {openings.map((opening) => {
        const wall = wallOf(rooms, opening);
        if (!wall) return null;
        const { along, inside } = wall;
        const half = opening.width / 2;
        const from: Point = [opening.x - along[0] * half, opening.y - along[1] * half];
        const to: Point = [opening.x + along[0] * half, opening.y + along[1] * half];
        const leaf: Point = [from[0] + inside[0] * opening.width, from[1] + inside[1] * opening.width];
        const turn = along[0] * inside[1] - along[1] * inside[0] > 0 ? 0 : 1;
        const line = { x1: from[0], y1: from[1], x2: to[0], y2: to[1] };
        return (
          <g key={opening.id}>
            <line {...line} stroke="var(--surface-1)" strokeWidth={WALL * 1.3} />
            {opening.kind === "window" && <line {...line} stroke="var(--accent-3)" strokeWidth={WALL / 2} />}
            {opening.kind === "door" && (
              <path
                d={`M${from} L${leaf} A${opening.width} ${opening.width} 0 0 ${turn} ${to}`}
                fill="none"
                stroke="var(--muted-foreground)"
                strokeWidth={0.03}
              />
            )}
          </g>
        );
      })}
      {rooms.map((room) => {
        const box = boxOf(room);
        const sides = `${lengthText(box.width, home.unit)} × ${lengthText(box.depth, home.unit)}`;
        const size = isRectangle(room) ? sides : t("bookings.sizes.upTo", { size: sides });
        // The longest text decides, so no text leaves its room.
        const font = Math.min(0.34, box.depth / 4, (box.width - 0.3) / (Math.max(room.name.length, size.length * 0.85) * 0.58));
        const x = box.left + box.width / 2;
        const y = box.top + box.depth / 2;
        // A very small room has its name and size only in the list below.
        if (font < 0.12) return null;
        return (
          // The edge in the colour of the panel keeps a door line out of the letters.
          <text key={room.id} textAnchor="middle" fontSize={font} stroke="var(--surface-1)" strokeWidth={font * 0.25} paintOrder="stroke">
            <tspan x={x} y={y - font * 0.15} fontWeight={500} fill="var(--foreground)">{room.name}</tspan>
            {/* Too small to read on a phone. The table has all sizes. */}
            <tspan className="max-sm:hidden" x={x} y={y + font * 1.05} fontSize={font * 0.85} fill="var(--muted-foreground)">{size}</tspan>
          </text>
        );
      })}
    </svg>
  );
}
