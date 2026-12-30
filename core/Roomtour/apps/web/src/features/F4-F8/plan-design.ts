// Only imports with a full file name, and types, so that the tests can read this file.
import type { Level } from "./home.ts";
import type { HomeState } from "./state";

/** What a business saves on its plan. The floors, the north and the address come from the plan. */
export type HomeDesign = Pick<HomeState, "wallColours" | "finishes" | "items" | "rooms" | "walls" | "closed">;

export const designOf = ({ wallColours, finishes, items, rooms, walls, closed }: HomeDesign): HomeDesign =>
  ({ wallColours, finishes, items, rooms, walls, closed });

/**
 * The saved design on the plan of now. A person can correct a plan after the design was saved:
 * parts of a room that is gone go away, and a new room keeps the furniture and look of `first`.
 */
export function mergeDesign(levels: Level[], first: HomeDesign, saved: HomeDesign): HomeDesign {
  // The API can send null for a field that is not set. The view knows only "not there".
  const design = JSON.parse(JSON.stringify(saved, (_, value) => value ?? undefined)) as HomeDesign;
  const roomIds = new Set(levels.flatMap((l) => l.rooms.map((r) => r.id)));
  const openingIds = new Set(levels.flatMap((l) => l.openings.map((o) => o.id)));
  // The key of a wall is "room:side", and the key of a room is its ID.
  const keep = <T,>(all: Record<string, T>) =>
    Object.fromEntries(Object.entries(all).filter(([key]) => roomIds.has(key.split(":")[0])));
  const known = new Set([...Object.keys(design.rooms), ...design.items.map((i) => i.roomId)]);
  return {
    wallColours: keep(design.wallColours),
    finishes: keep(design.finishes),
    walls: keep(design.walls),
    rooms: { ...first.rooms, ...keep(design.rooms) },
    items: [...design.items.filter((i) => roomIds.has(i.roomId)), ...first.items.filter((i) => !known.has(i.roomId))],
    closed: design.closed.filter((id) => openingIds.has(id)),
  };
}
