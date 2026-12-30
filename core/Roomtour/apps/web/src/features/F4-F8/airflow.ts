import { openingsOf, sideBearing, angleBetween, type Level, type Room, type Side } from "./home.ts";

export type Airflow = "good" | "medium" | "low";

/** FR-8.2 to FR-8.4. The wind does not change the score. */
export function airflow(level: Level, r: Room, sharedSides: Side[], closed: ReadonlySet<string>): Airflow {
  const open = openingsOf(level, r, sharedSides).filter((o) => !closed.has(o.id));
  if (new Set(open.filter((o) => o.toOutside).map((o) => o.side)).size >= 2) return "good";
  const toOtherRoom = open.some((o) => o.kind !== "window" && level.rooms.some((x) => x.id !== r.id && openingsOf(level, x, sharedSides).some((y) => y.id === o.id)));
  return open.some((o) => o.kind === "window" && o.toOutside) && toOtherRoom ? "medium" : "low";
}

/** True when wind from this direction enters through this side of the home. */
export const windEnters = (side: Side, northDeg: number, windFromDeg: number) =>
  angleBetween(sideBearing(side, northDeg), windFromDeg) < 80;
