// Sample data. No unit here is real, and each screen that shows it says so.
// A project shows them until it has a finished plan: `buildingOf` in building.ts decides.
import type { Level, Opening, Place, Room, RoomType, Side } from "../F4-F8/home.ts";
import type { Building, Unit } from "./facts.ts";

const room = (id: string, name: string, type: RoomType, x: number, y: number, w: number, d: number): Room =>
  ({ id, name, type, x, y, w, d });
const opening = (kind: Opening["kind"], id: string, x: number, y: number, width: number, main = false): Opening =>
  ({ id, kind, x, y, width, main });

type Plan = { sharedSides: Side[]; levels: Level[] };

/** 61.6 m². The corridor is at the top, and a neighbour is on the right. */
const small: Plan = {
  sharedSides: ["top", "right"],
  levels: [{
    index: 0,
    name: "Flat",
    rooms: [
      room("kitchen", "Kitchen", "kitchen", 0, 0, 2.8, 2.4),
      room("hall", "Hall", "hall", 2.8, 0, 2.6, 2.4),
      room("bath", "Bathroom", "toilet", 5.4, 0, 2.3, 2.4),
      room("living", "Living room", "living", 0, 2.4, 4.3, 5.6),
      room("main-bed", "Main bedroom", "mainBedroom", 4.3, 2.4, 3.4, 5.6),
    ],
    openings: [
      opening("door", "main", 4.1, 0, 0.95, true),
      opening("door", "kitchen-door", 2.8, 1.2, 0.9),
      opening("door", "bath-door", 5.4, 1.2, 0.8),
      opening("passage", "hall-living", 3.55, 2.4, 1.1),
      opening("door", "main-bed-door", 4.85, 2.4, 0.85),
      opening("window", "kitchen-w", 0, 1.2, 1.2),
      opening("window", "living-w1", 0, 5.2, 1.8),
      opening("window", "living-w2", 2.1, 8, 2.2),
      opening("window", "main-bed-w", 6, 8, 1.8),
    ],
  }],
};

/** 80.6 m². The corridor is at the top, and the other three sides are open. */
const big: Plan = {
  sharedSides: ["top"],
  levels: [{
    index: 0,
    name: "Flat",
    rooms: [
      room("kitchen", "Kitchen", "kitchen", 0, 0, 3.1, 2.4),
      room("utility", "Utility room", "store", 3.1, 0, 1.8, 2.4),
      room("dining", "Dining room", "dining", 0, 2.4, 4.9, 1.85),
      room("living", "Living room", "living", 0, 4.25, 4.9, 3.5),
      room("hall", "Hall", "hall", 4.9, 0, 1.2, 5.55),
      room("store", "Store", "store", 4.9, 5.55, 1.2, 2.2),
      room("bath", "Bathroom", "toilet", 6.1, 0, 2.2, 1.95),
      room("shower", "Shower room", "toilet", 8.3, 0, 2.1, 1.95),
      room("bed2", "Bedroom 2", "bedroom", 6.1, 1.95, 4.3, 2.6),
      room("main-bed", "Main bedroom", "mainBedroom", 6.1, 4.55, 4.3, 3.2),
    ],
    openings: [
      opening("door", "main", 5.5, 0, 0.95, true),
      opening("passage", "kitchen-dining", 1.5, 2.4, 1.2),
      opening("door", "utility-door", 4.9, 1.2, 0.8),
      opening("passage", "dining-hall", 4.9, 3.3, 1),
      opening("passage", "dining-living", 2.4, 4.25, 1.6),
      opening("door", "living-door", 4.9, 4.9, 0.9),
      opening("door", "store-door", 5.5, 5.55, 0.8),
      opening("door", "bath-door", 6.1, 1, 0.8),
      opening("door", "bed2-door", 6.1, 3.8, 0.85),
      opening("door", "main-bed-door", 6.1, 5.05, 0.85),
      opening("door", "shower-door", 9.3, 1.95, 0.8),
      opening("window", "kitchen-w", 0, 1.2, 1.2),
      opening("window", "dining-w", 0, 3.3, 1.2),
      opening("window", "living-w1", 0, 6, 1.8),
      opening("window", "living-w2", 2.4, 7.75, 2.4),
      opening("window", "shower-w", 10.4, 1, 0.6),
      opening("window", "bed2-w", 10.4, 3.2, 1.6),
      opening("window", "main-bed-w1", 10.4, 6.2, 1.6),
      opening("window", "main-bed-w2", 8.2, 7.75, 1.6),
    ],
  }],
};

const LONDON: Place = { name: "London, United Kingdom", lat: 51.5055, lon: -0.0754, timezone: "Europe/London" };

/** The units are around one core, so the main doors face the middle of the building. */
const unit = (no: string, floor: number, plan: Plan, northDeg: number, price: number | null): Unit =>
  ({ no, floor, price, northDeg, ...plan });

/** The same units, sizes and prices as the sample project of the Architect view. */
export const SAMPLE_BUILDING: Building = {
  name: "Canary View",
  floors: 12,
  currency: "GBP",
  place: LONDON,
  units: [
    unit("A-501", 5, small, 0, 465_000),
    unit("A-502", 5, small, 180, 460_000),
    unit("A-503", 5, big, 90, 679_000),
    unit("A-504", 5, big, 270, 685_000),
    unit("A-1102", 11, small, 180, null), // No price yet, to show "Not available".
    unit("A-1103", 11, small, 90, 540_000),
    unit("A-1104", 11, small, 270, 548_000),
  ],
};

/** A person who works alone has a home, not a building. */
export const ONE_HOME: Building = { ...SAMPLE_BUILDING, units: SAMPLE_BUILDING.units.slice(0, 1) };
