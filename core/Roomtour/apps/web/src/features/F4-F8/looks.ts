import {
  BACK, checkItem, findPlace, footprint, isFromPlan, isLivingDining, styleSize, type Item, type ItemType, type Rotation, type Style,
} from "./fit.ts";
import { boundary, SIDES, sideOf, type Level, type Room, type RoomType, type Side } from "./home.ts";
import type { Finish } from "./materials.ts";

// The designs of the walls, and the ready-made looks. The colours are data, the same as the paints.

export const WALL_DESIGNS = ["plain", "feature", "slats", "slatsDark", "arches", "panels", "classic", "padded", "stone", "brick", "concrete", "wallpaper", "fluted", "lattice",
  "plaster", "grassPaper", "rattan", "leather", "travertine", "blackMarble", "greenOnyx", "blueTiles", "oldBrick", "whiteBrick", "stoneWall"] as const;
export type WallDesign = (typeof WALL_DESIGNS)[number];
export const WALL_ART = ["none", "one", "three", "mirror", "gallery", "shelves",
  "goldPalm", "sea", "mountains", "brush", "archMirror", "threeMirrors"] as const;
export type WallArt = (typeof WALL_ART)[number];
export type Wall = { design?: WallDesign; art?: WallArt };

export const LOOK_IDS = ["warm", "nordic", "classic", "dark", "japandi", "coastal", "indian", "industrial", "earthy", "luxury", "boutique", "cosy", "loft", "riviera"] as const;
export type LookId = (typeof LOOK_IDS)[number];
export type RoomLook = { look: LookId; feature: Side; ceiling?: "plain" | "cove"; fan?: boolean; curtain?: string };

type Look = {
  wall: string; fabric: string; curtain: string; finish: Finish; ceiling: "plain" | "cove"; fan: boolean;
  living: WallDesign; bed: WallDesign; other: WallDesign; art: WallArt;
  styles: Partial<Record<ItemType, Style>>;
};
export const LOOKS: Record<LookId, Look> = {
  warm: {
    wall: "#ece6db", fabric: "#a3917f", curtain: "#b7b0a5", finish: "marble", ceiling: "cove", fan: true,
    living: "feature", bed: "padded", other: "slats", art: "none",
    styles: { sofa: "corner", coffeeTable: "round", tvUnit: "floating", doubleBed: "padded", wardrobe: "fluted", diningTable: "marble", rug: "plain" },
  },
  nordic: {
    wall: "#f1efe9", fabric: "#c3bdb0", curtain: "#e4dfd4", finish: "wood", ceiling: "plain", fan: false,
    living: "slats", bed: "panels", other: "plain", art: "three",
    styles: { sofa: "straight", coffeeTable: "wood", tvUnit: "cabinet", doubleBed: "wood", wardrobe: "gloss", diningTable: "wood", rug: "border" },
  },
  classic: {
    wall: "#d5d9cc", fabric: "#8c9a86", curtain: "#e6ddcb", finish: "herringbone", ceiling: "cove", fan: true,
    living: "classic", bed: "classic", other: "classic", art: "one",
    styles: { sofa: "curved", coffeeTable: "round", tvUnit: "cabinet", doubleBed: "padded", wardrobe: "gloss", diningTable: "wood", rug: "border" },
  },
  dark: {
    wall: "#b9b4ad", fabric: "#565a60", curtain: "#6f6b67", finish: "herringbone", ceiling: "cove", fan: false,
    living: "stone", bed: "slatsDark", other: "slatsDark", art: "none",
    styles: { sofa: "corner", coffeeTable: "round", tvUnit: "floating", doubleBed: "padded", wardrobe: "gloss", diningTable: "marble", rug: "plain" },
  },
  japandi: {
    wall: "#e9e2d5", fabric: "#d3c9b8", curtain: "#ded5c5", finish: "wood", ceiling: "plain", fan: false,
    living: "fluted", bed: "slats", other: "panels", art: "one",
    styles: { sofa: "straight", armchair: "lounge", coffeeTable: "wood", tvUnit: "cabinet", doubleBed: "wood", singleBed: "wood", wardrobe: "fluted", diningTable: "wood", rug: "plain" },
  },
  coastal: {
    wall: "#eef1ef", fabric: "#7f9db0", curtain: "#e8ebe6", finish: "wood", ceiling: "plain", fan: true,
    living: "classic", bed: "wallpaper", other: "plain", art: "three",
    styles: { sofa: "straight", coffeeTable: "wood", tvUnit: "cabinet", doubleBed: "padded", wardrobe: "gloss", diningTable: "wood", rug: "border" },
  },
  indian: {
    wall: "#f0e2c4", fabric: "#9c4f3c", curtain: "#d2a24c", finish: "terracotta", ceiling: "cove", fan: true,
    living: "lattice", bed: "lattice", other: "arches", art: "none",
    styles: { sofa: "straight", coffeeTable: "wood", tvUnit: "cabinet", doubleBed: "wood", singleBed: "wood", wardrobe: "fluted", diningTable: "wood", rug: "pattern" },
  },
  industrial: {
    wall: "#cfcbc4", fabric: "#6b5648", curtain: "#77736d", finish: "concrete", ceiling: "plain", fan: true,
    living: "brick", bed: "concrete", other: "brick", art: "none",
    styles: { sofa: "straight", armchair: "lounge", coffeeTable: "wood", tvUnit: "cabinet", doubleBed: "wood", wardrobe: "fluted", diningTable: "wood", rug: "pattern" },
  },
  earthy: {
    wall: "#e3c9b0", fabric: "#a9765a", curtain: "#ece0cf", finish: "darkWood", ceiling: "plain", fan: true,
    living: "wallpaper", bed: "arches", other: "wallpaper", art: "none",
    styles: { sofa: "curved", coffeeTable: "round", tvUnit: "cabinet", doubleBed: "padded", wardrobe: "fluted", diningTable: "wood", rug: "pattern" },
  },
  luxury: {
    wall: "#e6e1da", fabric: "#4f6353", curtain: "#cfc6b8", finish: "marble", ceiling: "cove", fan: false,
    living: "stone", bed: "padded", other: "stone", art: "mirror",
    styles: { sofa: "curved", coffeeTable: "round", tvUnit: "floating", doubleBed: "padded", wardrobe: "gloss", diningTable: "marble", rug: "border" },
  },
  boutique: {
    wall: "#d9ddd2", fabric: "#4f6353", curtain: "#c9bfae", finish: "darkHerringbone", ceiling: "cove", fan: false,
    living: "greenOnyx", bed: "leather", other: "travertine", art: "none",
    styles: { sofa: "chesterfield", armchair: "greenWing", coffeeTable: "roundGold", tvUnit: "blackTv", doubleBed: "tealBed", wardrobe: "fluted", diningTable: "walnutSet", rug: "navyRug" },
  },
  cosy: {
    wall: "#efe7d9", fabric: "#d3c9b8", curtain: "#e6dccb", finish: "carpetCream", ceiling: "cove", fan: true,
    living: "plaster", bed: "grassPaper", other: "plaster", art: "goldPalm",
    styles: { sofa: "creamSofa", armchair: "oakTub", coffeeTable: "drumTable", tvUnit: "tileTv", doubleBed: "lowGrey", wardrobe: "fluted", diningTable: "roundSet", rug: "classicRug" },
  },
  loft: {
    wall: "#dcd7cf", fabric: "#6b5648", curtain: "#8a847b", finish: "darkWood", ceiling: "plain", fan: true,
    living: "oldBrick", bed: "oldBrick", other: "whiteBrick", art: "brush",
    styles: { sofa: "leatherSofa", armchair: "leatherClub", coffeeTable: "twinTables", tvUnit: "blackTv", doubleBed: "ironBed", wardrobe: "fluted", diningTable: "loftSet", rug: "kilimRug" },
  },
  riviera: {
    wall: "#f1f3f0", fabric: "#5f7488", curtain: "#e8ebe6", finish: "paleOak", ceiling: "plain", fan: true,
    living: "travertine", bed: "grassPaper", other: "blueTiles", art: "sea",
    styles: { sofa: "navySofa", armchair: "goldFrame", coffeeTable: "marbleGold", tvUnit: "tileTv", doubleBed: "goldBed", wardrobe: "gloss", diningTable: "farmSet", rug: "zigzagRug" },
  },
};
export const FABRICS = ["#a3917f", "#c3bdb0", "#ece4d6", "#8c9a86", "#5f7488", "#565a60", "#b5735a", "#7b4b45", "#d2a24c", "#4f6353", "#3a475a", "#c99a94"] as const;

/** Designs that suit the room, best first. */
export const SUGGESTED: Record<RoomType, WallDesign[]> = {
  living: ["feature", "stone", "fluted"], mainBedroom: ["padded", "slats", "wallpaper"], bedroom: ["padded", "wallpaper", "slats"],
  dining: ["slats", "arches"], hall: ["classic", "panels"], prayer: ["lattice", "stone"], stairs: ["classic"], kitchen: [], toilet: ["stone"], store: [],
};

const WET: RoomType[] = ["kitchen", "toilet"];
export const hasCurtains = (type: RoomType) => type === "living" || type === "bedroom" || type === "mainBedroom" || type === "dining";

/** The design of one wall: the choice of the user, or else the one of the look. */
export function wallLook(r: Room, side: Side, rooms: Record<string, RoomLook>, walls: Record<string, Wall>) {
  const own = walls[`${r.id}:${side}`];
  const room = rooms[r.id];
  if (!room || room.feature !== side || WET.includes(r.type) || r.type === "store") {
    return { design: own?.design ?? "plain", art: own?.art ?? "none" } as const;
  }
  const look = LOOKS[room.look];
  const design = r.type === "living" ? look.living : r.type === "bedroom" || r.type === "mainBedroom" ? look.bed : look.other;
  return { design: own?.design ?? design, art: own?.art ?? look.art };
}

export const roomFinish = (r: Room, look: RoomLook | undefined): Finish =>
  WET.includes(r.type) || !look ? "tile" : LOOKS[look.look].finish;

export const facing = (rot: Rotation) => ({ 0: [0, 1], 90: [-1, 0], 180: [0, -1], 270: [1, 0] } as const)[rot];

/** The best wall for a design: behind the sofa or the bed, or else the longest wall with the fewest openings. */
function featureSide(level: Level, r: Room, items: Item[]): Side {
  const main = items.find((i) => i.roomId === r.id && ["sofa", "doubleBed", "singleBed", "kitchenCounter", "basin"].includes(i.type));
  if (main) return BACK[main.rot];
  const free = (side: Side) => {
    const b = boundary(r, side);
    return b.to - b.from - 2 * level.openings.filter((o) => sideOf(r, o) === side).reduce((sum, o) => sum + o.width, 0);
  };
  return SIDES.reduce((best, side) => (free(side) > free(best) ? side : best));
}

const ROUND: readonly Style[] = ["round", "drumTable", "roundGold", "roundSet"];

/** Furniture of the plan keeps its place and its size, so it gets a model that suits this shape. */
function restyle(item: Item, look: Look): Item {
  let style = look.styles[item.type];
  // A corner sofa needs more depth, and a round table needs equal sides.
  if (style === "corner" && item.d < 1.3) style = "straight";
  if (style && ROUND.includes(style) && Math.abs(item.w - item.d) > 0.15 * item.w) style = "wood";
  return { ...item, h: styleSize(item.type, style).h, fabric: look.fabric, ...(style && { style }) };
}

/** Give a room a look: the models of its furniture, and the things that a finished room has. Items of the user stay where they are. */
export function applyLook(
  level: Level, r: Room, items: Item[], ceiling: number, id: LookId, nameOf: (type: ItemType) => string,
): { items: Item[]; room: RoomLook } {
  const look = LOOKS[id];
  const styled = (i: Item): Item => ({ ...i, style: look.styles[i.type] ?? i.style, fabric: look.fabric });
  const own = items.filter((i) => i.roomId === r.id && i.added).map(styled);
  let mine = items.filter((i) => i.roomId === r.id && !i.added);
  const rest = items.filter((i) => i.roomId !== r.id);
  const make = (type: ItemType): Item => ({
    id: `${r.id}-${type}`, type, name: nameOf(type), roomId: r.id, ...styleSize(type, look.styles[type]),
    x: r.x + r.w / 2, y: r.y + r.d / 2, rot: 0, added: false, fabric: look.fabric,
    ...(look.styles[type] && { style: look.styles[type] }),
  });
  /** The item, only if it has a good place between the items that are there. */
  const place = (item: Item, others: Item[], middle = false, face?: Rotation): Item[] => {
    const { result, pose } = findPlace(item, level, r, others, ceiling, middle, face);
    return pose && result.fit !== "no" ? [{ ...item, ...pose }] : [];
  };

  if (mine.some(isFromPlan)) mine = mine.map((i) => (isFromPlan(i) ? restyle(i, look) : styled(i)));
  else if (r.type === "living" && mine.some((i) => i.type === "sofa")) {
    let done: Item[] = place(make("sofa"), own);
    if (!done.length) done = place({ ...make("sofa"), ...styleSize("sofa"), style: "straight" }, own);
    const sofa = done[0];
    if (sofa) {
      const tv = place(make("tvUnit"), [...own, ...done], false, ((sofa.rot + 180) % 360) as Rotation);
      done.push(...tv);
      // The table and the rug stand in front of the seats.
      const table = make("coffeeTable");
      const [fx, fy] = facing(sofa.rot);
      const corner = sofa.style === "corner";
      const out = corner ? 0.95 - sofa.d / 2 + table.d / 2 + 0.4 : sofa.d / 2 + table.d / 2 + 0.4;
      // Beside the long part of a corner sofa, which is on its left.
      const aside = corner ? 0.475 : 0;
      const spot = { ...table, rot: sofa.rot, x: sofa.x + fx * out + fy * aside, y: sofa.y + fy * out - fx * aside };
      const good = checkItem(spot, level, [...own, ...done], ceiling).fit !== "no";
      const placed = good ? [spot] : place(table, [...own, ...done], true);
      if (placed.length) {
        const t = placed[0];
        const rug = { ...make("rug"), fabric: look.curtain, x: t.x, y: t.y, rot: sofa.rot };
        const [hw, hd] = sofa.rot % 180 ? [rug.d / 2, rug.w / 2] : [rug.w / 2, rug.d / 2];
        rug.x = Math.min(r.x + r.w - hw, Math.max(r.x + hw, rug.x));
        rug.y = Math.min(r.y + r.d - hd, Math.max(r.y + hd, rug.y));
        if (footprint(rug).x1 >= r.x && footprint(rug).y1 >= r.y) done.push(rug);
        done.push(t);
      }
      if (isLivingDining(r)) done.push(...place(make("diningTable"), [...own, ...done], true));
      done.push(...place(make("armchair"), [...own, ...done], false));
      done.push(...place(make("plant"), [...own, ...done]));
      mine = done;
    }
  } else {
    mine = mine.filter((i) => i.type !== "plant" && i.type !== "rug").map((i) => {
      const next = { ...styled(i), ...styleSize(i.type, look.styles[i.type]) };
      return checkItem(next, level, [...own, ...mine], ceiling).fit === "no" ? styled(i) : next;
    });
    if (r.type === "bedroom" || r.type === "mainBedroom" || r.type === "dining") mine.push(...place(make("plant"), [...own, ...mine]));
  }
  const all = [...own, ...mine];
  return { items: [...rest, ...all], room: { look: id, feature: featureSide(level, r, all) } };
}
