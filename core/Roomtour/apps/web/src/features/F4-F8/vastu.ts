import { homeCentre, normalise, sideBearing, sideOf, type Level, type RoomType } from "./home.ts";

export const DIRECTIONS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"] as const;
export type Direction = (typeof DIRECTIONS)[number];
export type VastuItem = "mainDoor" | "kitchen" | "mainBedroom" | "living" | "prayer" | "toilet";
export type VastuResult = "match" | "noMatch" | "noRule" | "notFound";

/**
 * FR-6.3. Sources: Square Yards, and JK Cement for the prayer room. Traditions differ, so a person who
 * knows Vastu must check this table. Each "bad" direction needs a reason in en.json: vastu.why.<item>.<direction>.
 */
export const VASTU_RULES: Record<VastuItem, { good: Direction[]; bad: Direction[] }> = {
  mainDoor: { good: ["N", "E", "NE"], bad: ["S", "SW", "SE"] },
  kitchen: { good: ["SE", "NW"], bad: ["NE", "SW", "N"] },
  mainBedroom: { good: ["SW"], bad: ["NE", "SE"] },
  living: { good: ["N", "E", "NE"], bad: [] },
  prayer: { good: ["NE", "N", "E"], bad: ["S", "SW"] },
  toilet: { good: ["NW", "N", "SE"], bad: ["NE", "SW"] },
};

export const toDirection = (bearing: number): Direction => DIRECTIONS[Math.round(normalise(bearing) / 45) % 8];

export type VastuRow = { item: VastuItem; id: string; name: string; level: string; direction: Direction | null; result: VastuResult };

export function checkVastu(levels: Level[], northDeg: number): VastuRow[] {
  const judge = (item: VastuItem, direction: Direction): VastuResult =>
    VASTU_RULES[item].good.includes(direction) ? "match" : VASTU_RULES[item].bad.includes(direction) ? "noMatch" : "noRule";

  return (Object.keys(VASTU_RULES) as VastuItem[]).flatMap((item) => {
    const rows = levels.flatMap((level): VastuRow[] => {
      if (item === "mainDoor") {
        return level.openings.filter((o) => o.main).flatMap((o) => {
          const side = level.rooms.map((r) => sideOf(r, o)).find(Boolean);
          if (!side) return [];
          const direction = toDirection(sideBearing(side, northDeg));
          return [{ item, id: o.id, name: "", level: level.name, direction, result: judge(item, direction) }];
        });
      }
      const centre = homeCentre(level);
      return level.rooms.filter((r) => r.type === (item as RoomType)).map((r) => {
        const dx = r.x + r.w / 2 - centre.x;
        const dy = r.y + r.d / 2 - centre.y;
        const base = { item, id: r.id, name: r.name, level: level.name };
        // A room in the middle of the home has no direction.
        if (Math.hypot(dx, dy) < 0.3) return { ...base, direction: null, result: "noRule" as const };
        const direction = toDirection((Math.atan2(dx, -dy) * 180) / Math.PI + northDeg);
        return { ...base, direction, result: judge(item, direction) };
      });
    });
    return rows.length ? rows : [{ item, id: item, name: "", level: "", direction: null, result: "notFound" as const }];
  });
}
