/**
 * What sort of room this is, and the colour that stands for it.
 *
 * The plan does not say what a room is for, so we read it from the name the
 * person confirms on the check screen. The same kind drives the floor material
 * in 3D, so a bathroom is tiled in the model and blue on the plan: one idea,
 * shown the same way everywhere.
 *
 * Colour here is a category, not decoration. Every place that uses it also
 * says the kind in words, because colour alone never carries meaning
 * (DESIGN.md rule 8).
 */

import type { Room } from "./sample";

export type RoomKind = "living" | "sleeping" | "wet" | "other";

const PATTERNS: [RoomKind, RegExp][] = [
  ["wet", /\b(bath|toilet|wc|washroom|shower|kitchen|utility|laundry)\b/i],
  ["sleeping", /\b(bed|bedroom|master|guest|nursery)\b/i],
  ["living", /\b(living|hall|lounge|drawing|dining|family)\b/i],
];

export function roomKind(room: Pick<Room, "id" | "name">): RoomKind {
  for (const [kind, pattern] of PATTERNS) {
    if (pattern.test(room.name) || pattern.test(room.id)) return kind;
  }
  return "other";
}

export const KIND_LABEL: Record<RoomKind, string> = {
  living: "Living",
  sleeping: "Sleeping",
  wet: "Water",
  other: "Other",
};

/** Classes for a chip that names the kind. */
export const KIND_CHIP: Record<RoomKind, string> = {
  living: "bg-accent-muted text-accent",
  sleeping: "bg-accent-2-muted text-accent-2",
  wet: "bg-accent-3-muted text-accent-3",
  other: "bg-surface-2 text-muted-foreground",
};

/** The flat colour for a room on the plan, as a CSS variable name. */
export const KIND_VAR: Record<RoomKind, string> = {
  living: "var(--accent)",
  sleeping: "var(--accent-2)",
  wet: "var(--accent-3)",
  other: "var(--muted-foreground)",
};
