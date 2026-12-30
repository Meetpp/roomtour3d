/** The place of a plan on the real map. */

import type { PlanHome } from "@/api";

/** The same number as the API uses for the buildings near a home. */
const METRES_PER_DEGREE = 111_320;
/** Closer than this, a moved pin is still the same address. */
const SAME_ADDRESS_METRES = 500;
/** The plot can be some streets away from the middle of the place that a person searched. */
const SAME_PLACE_METRES = 2000;

const ON_MAP = "Point on the map";

export type Point = { lat: number; lon: number };

const widthOf = (lat: number) => METRES_PER_DEGREE * Math.cos((lat * Math.PI) / 180);

/** Moves a point by metres. */
export const moveBy = ({ lat, lon }: Point, east: number, north: number): Point => ({
  lat: lat + north / METRES_PER_DEGREE,
  lon: lon + east / widthOf(lat),
});

export function pointOf(address: PlanHome["address"]): Point | null {
  return address && address.lat !== null && address.lon !== null ? { lat: address.lat, lon: address.lon } : null;
}

const metresBetween = (a: Point, b: Point) => Math.hypot((a.lat - b.lat) * METRES_PER_DEGREE, (a.lon - b.lon) * widthOf(a.lat));

/** A place that the person searched: where it is, and the area of a town or a district. */
export type Sought = Point & { kind: string; box: [west: number, south: number, east: number, north: number] | null };

/** True when a point belongs to the place that the person searched. A country says too little about it. */
export function isAt({ kind, box, ...place }: Sought, at: Point): boolean {
  if (kind === "country" || kind === "region") return false;
  return metresBetween(at, place) < SAME_PLACE_METRES || (!!box && at.lon >= box[0] && at.lon <= box[2] && at.lat >= box[1] && at.lat <= box[3]);
}

/**
 * The address after a person puts the building on a point. `sought` is the name of the place that
 * the person searched just before. Without it, the name stays while the building is near it. Far
 * away it would be wrong, so the point itself becomes the name.
 */
export function addressAt(old: PlanHome["address"], { lat, lon }: Point, sought: string | null = null): NonNullable<PlanHome["address"]> {
  const from = pointOf(old);
  const near = !from || metresBetween({ lat, lon }, from) < SAME_ADDRESS_METRES;
  const name = sought ? sought : near && old?.name && !old.name.startsWith(ON_MAP) ? old.name : `${ON_MAP} (${lat.toFixed(5)}, ${lon.toFixed(5)})`;
  // The weather service finds the time zone of the new point.
  return { name, lat, lon, timezone: null };
}
/** The part of the map that shows a kind of place well. */
export const zoomFor = (kind: string) =>
  ({ country: 4, region: 6, district: 9, place: 12, locality: 14, neighborhood: 15, postcode: 13, street: 17 })[kind] ?? 18;
