"use client";

import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { areaSqm, homeBounds, type Home, type Opening, type Room } from "../sample";
import { KIND_VAR, roomKind } from "../room-kind";

const PAD = 40;

/** Where an opening sits, in plan coordinates. */
function openingLine(room: Room, opening: Opening) {
  const { x, y, width, depth } = room;
  switch (opening.wall) {
    case "north":
      return { x1: x + opening.offset, y1: y, x2: x + opening.offset + opening.width, y2: y };
    case "south":
      return {
        x1: x + opening.offset,
        y1: y + depth,
        x2: x + opening.offset + opening.width,
        y2: y + depth,
      };
    case "west":
      return { x1: x, y1: y + opening.offset, x2: x, y2: y + opening.offset + opening.width };
    case "east":
      return {
        x1: x + width,
        y1: y + opening.offset,
        x2: x + width,
        y2: y + opening.offset + opening.width,
      };
  }
}

/** Top down plan, drawn from the same data the 3D view uses. */
export function FloorPlan({
  home,
  selectedId,
  onSelect,
  className,
  children,
}: {
  home: Home;
  selectedId?: string | null;
  onSelect?: (id: string) => void;
  className?: string;
  /** More SVG on top of the rooms, in the centimetres of the plan. */
  children?: ReactNode;
}) {
  const bounds = homeBounds(home);

  return (
    <svg
      viewBox={`${-PAD} ${-PAD} ${bounds.width + PAD * 2} ${bounds.depth + PAD * 2}`}
      className={cn("h-full w-full", className)}
      role="img"
      aria-label={`Floor plan of ${home.name}`}
    >
      {home.rooms.map((room) => {
        const selected = selectedId === room.id;
        // Each room is tinted by what it is for, so the plan and the 3D home
        // tell the same story. The name is always written on it too.
        const kindColour = KIND_VAR[roomKind(room)];
        return (
          <g
            key={room.id}
            onClick={onSelect ? () => onSelect(room.id) : undefined}
            className={cn(
              "transition-opacity duration-[var(--duration-fast)] ease-[var(--ease-standard)]",
              onSelect && "cursor-pointer",
              selectedId && !selected && "opacity-45"
            )}
          >
            <rect
              x={room.x}
              y={room.y}
              width={room.width}
              height={room.depth}
              className="transition-opacity duration-[var(--duration-fast)]"
              fill={kindColour}
              fillOpacity={selected ? 0.3 : 0.14}
              stroke={kindColour}
              strokeWidth={selected ? 12 : 8}
              strokeOpacity={selected ? 1 : 0.5}
            />

            {room.openings.map((opening, index) => {
              const line = openingLine(room, opening);
              return (
                <line
                  key={index}
                  {...line}
                  strokeWidth={10}
                  strokeLinecap="round"
                  style={{
                    stroke:
                      opening.kind === "door" ? "var(--accent)"
                      : opening.kind === "passage" ? "var(--surface-3)"
                      : "var(--muted-foreground)",
                  }}
                  strokeDasharray={opening.kind === "window" ? "22 18" : undefined}
                />
              );
            })}

            <text
              x={room.x + room.width / 2}
              y={room.y + room.depth / 2 - 10}
              textAnchor="middle"
              className="fill-foreground"
              style={{ fontSize: 34, fontWeight: 500 }}
            >
              {room.name}
            </text>
            <text
              x={room.x + room.width / 2}
              y={room.y + room.depth / 2 + 32}
              textAnchor="middle"
              className="fill-muted-foreground"
              style={{ fontSize: 28 }}
            >
              {areaSqm(room).toFixed(1)} m²
            </text>
          </g>
        );
      })}
      {children}
    </svg>
  );
}
