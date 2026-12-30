/** A room that the reading missed, placed by the person beside a room that we have. */

import type { PlanHome, PlanRoom } from "@/api";
import { boxOf, type Side } from "./plan-home.ts";
import { rectanglesOf } from "./to-explorer.ts";

export type RoomType = PlanRoom["type"];

export const ROOM_TYPES: [type: RoomType, label: string][] = [
  ["living", "Living room"], ["kitchen", "Kitchen"], ["dining", "Dining room"], ["mainBedroom", "Main bedroom"], ["bedroom", "Bedroom"],
  ["toilet", "Bathroom or toilet"], ["prayer", "Prayer room"], ["store", "Store"], ["stairs", "Stairs"], ["hall", "Hall or passage"],
  ["balcony", "Balcony"], ["other", "Other"],
];

const WORDS: [RoomType, RegExp][] = [
  ["toilet", /\b(bath|bathroom|toilet|wc|washroom|shower|powder)\b/i],
  ["mainBedroom", /\b(main|master)\b.*\bbed ?room\b/i],
  ["bedroom", /\bbed ?room\b/i],
  ["living", /\b(living|lounge|drawing)\b/i],
  ["kitchen", /\bkitchen\b/i],
  ["dining", /\bdining\b/i],
  ["balcony", /\b(balcony|terrace)\b/i],
  ["prayer", /\b(prayer|pooja|puja)\b/i],
  ["store", /\b(store|storage)\b/i],
  ["stairs", /\b(stairs?|staircase)\b/i],
  ["hall", /\b(hall|passage|corridor|lobby|foyer)\b/i],
];

/** "Bathroom" is a toilet. The type decides the furniture and the floor in 3D. Null: the name does not say it. */
export const typeOfName = (name: string): RoomType | null => WORDS.find(([, words]) => words.test(name))?.[0] ?? null;

/** Rooms share their wall lines, and a line can be some millimetres off. */
const TOUCH = 0.02;
const round = (value: number) => Math.round(value * 1000) / 1000;

type NewRoom = { name: string; type: RoomType; beside: string; side: Side; width: number; depth: number };

/** The home with the new room on that side of a room. Null: another room is in the way. */
export function withRoom(home: PlanHome, { name, type, beside, side, width, depth }: NewRoom): PlanHome | null {
  const next = home.rooms.find((room) => room.id === beside);
  if (!next) return null;
  const { left, top, width: wide, depth: deep } = boxOf(next);
  const flat = side === "north" || side === "south";
  const taken = home.rooms.flatMap((room) => rectanglesOf(room.corners));
  // First from the left or the top corner of the wall, then up to its other end.
  for (const slide of [0, flat ? wide - width : deep - depth]) {
    const x = round(flat ? left + slide : side === "west" ? left - width : left + wide);
    const y = round(flat ? (side === "north" ? top - depth : top + deep) : top + slide);
    const [right, bottom] = [round(x + width), round(y + depth)];
    const hit = taken.some((r) => x < r.x + r.w - TOUCH && right > r.x + TOUCH && y < r.y + r.d - TOUCH && bottom > r.y + TOUCH);
    if (hit) continue;
    const ids = new Set(home.rooms.map((room) => room.id));
    let number = home.rooms.length + 1;
    while (ids.has(`room-${number}`)) number += 1;
    const corners: PlanRoom["corners"] = [[x, y], [right, y], [right, bottom], [x, bottom]];
    return { ...home, rooms: [...home.rooms, { id: `room-${number}`, name, type, corners, printedSize: null, note: null }] };
  }
  return null;
}
