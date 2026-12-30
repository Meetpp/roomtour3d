/**
 * The one house of the landing page. It is a SAMPLE, and the page says so.
 * Rooms are the ones of the team's sample bungalow, with larger windows.
 * Metres, from the top left of the plan. y = 10 is the street side.
 */
export const HOUSE = { width: 12, depth: 10, ceiling: 3, storey: 3.3 };

export type PlanRoom = { id: string; name: string; x: number; y: number; w: number; d: number };
export type PlanOpening = {
  id: string;
  kind: "door" | "window" | "passage";
  /** Centre of the opening. */
  x: number;
  y: number;
  width: number;
};
export type PlanLevel = { rooms: PlanRoom[]; openings: PlanOpening[] };

const room = (id: string, name: string, x: number, y: number, w: number, d: number): PlanRoom => ({ id, name, x, y, w, d });
const opening = (kind: PlanOpening["kind"], id: string, x: number, y: number, width: number): PlanOpening => ({ id, kind, x, y, width });

export const LEVELS: PlanLevel[] = [
  {
    rooms: [
      room("kitchen", "Kitchen", 0, 0, 4, 4),
      room("dining", "Dining room", 4, 0, 4, 4),
      room("toilet", "Toilet", 8, 0, 2, 2.2),
      room("store", "Store room", 10, 0, 2, 2.2),
      room("stairs", "Stairs", 8, 2.2, 4, 1.8),
      room("living", "Living room", 0, 4, 7, 6),
      room("entrance", "Entrance", 7, 4, 1.5, 6),
      room("bed", "Bedroom", 8.5, 4, 3.5, 6),
    ],
    openings: [
      opening("door", "main", 7.75, 10, 1.1),
      opening("passage", "kitchen-dining", 4, 2, 2.4),
      opening("passage", "dining-living", 5.5, 4, 1.4),
      opening("passage", "dining-stairs", 8, 3.1, 1.1),
      opening("door", "toilet-door", 9, 2.2, 0.8),
      opening("door", "store-door", 11, 2.2, 0.8),
      opening("passage", "living-entrance", 7, 7, 1.4),
      opening("door", "bed-door", 8.5, 5, 0.9),
      opening("window", "kitchen-w", 0, 2, 1.8),
      opening("window", "dining-w", 6, 0, 2.6),
      opening("window", "toilet-w", 9, 0, 0.6),
      opening("window", "store-w", 12, 1.1, 0.8),
      opening("window", "living-w1", 0, 7, 3.6),
      opening("window", "living-w2", 3.5, 10, 5.4),
      opening("window", "bed-w1", 12, 7, 1.8),
      opening("window", "bed-w2", 10.2, 10, 2.4),
    ],
  },
  {
    rooms: [
      room("bed2", "Bedroom 2", 0, 0, 4.5, 5),
      room("lounge", "Family lounge", 4.5, 0, 3.5, 5),
      room("bath", "Bathroom", 8, 0, 4, 2.2),
      room("stairs", "Stairs", 8, 2.2, 4, 1.8),
      room("main-bed", "Main bedroom", 0, 5, 5.5, 5),
      room("landing", "Landing", 5.5, 5, 2.5, 5),
      room("bed3", "Bedroom 3", 8, 4, 4, 6),
    ],
    openings: [
      opening("passage", "lounge-stairs", 8, 3.1, 1.1),
      opening("passage", "lounge-landing", 6.8, 5, 1.4),
      opening("door", "bed2-door", 4.5, 3.8, 0.9),
      opening("door", "main-bed-door", 5.5, 6, 0.9),
      opening("door", "bed3-door", 8, 6, 0.9),
      opening("door", "bath-door", 9, 2.2, 0.8),
      opening("window", "bed2-w1", 0, 2.5, 2),
      opening("window", "bed2-w2", 2.2, 0, 2),
      opening("window", "lounge-w", 6.2, 0, 2.4),
      opening("window", "bath-w", 10.5, 0, 0.8),
      opening("window", "main-bed-w1", 0, 7.5, 1.8),
      opening("window", "main-bed-w2", 2.7, 10, 4),
      opening("window", "landing-w", 6.8, 10, 1.7),
      opening("window", "bed3-w1", 12, 7, 1.8),
      opening("window", "bed3-w2", 10, 10, 2.8),
    ],
  },
];
