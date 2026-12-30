import { getPosition } from "suncalc";
import { angleBetween, openingsOf, sideBearing, type Level, type Place, type Room, type Side } from "./home.ts";

const formatters = new Map<string, Intl.DateTimeFormat>();

/** Minutes that the time zone is ahead of UTC at this moment. */
function offsetMinutes(at: number, timeZone: string): number {
  let format = formatters.get(timeZone);
  if (!format) {
    format = new Intl.DateTimeFormat("en-GB", {
      timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
    });
    formatters.set(timeZone, format);
  }
  const p = Object.fromEntries(format.formatToParts(at).map((part) => [part.type, Number(part.value)]));
  return Math.round((Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) - at) / 60_000);
}

/** The local date (YYYY-MM-DD) and minute of the day at the address, as a real moment. */
export function localTime(date: string, minutes: number, timeZone: string): Date {
  const asUtc = Date.parse(`${date}T00:00:00Z`) + minutes * 60_000;
  const first = asUtc - offsetMinutes(asUtc, timeZone) * 60_000;
  return new Date(asUtc - offsetMinutes(first, timeZone) * 60_000);
}

/** The date and the minute of the day at the address now. */
export function nowAt(timeZone: string, now = Date.now()): { date: string; minutes: number } {
  const local = new Date(now + offsetMinutes(now, timeZone) * 60_000);
  return { date: local.toISOString().slice(0, 10), minutes: local.getUTCHours() * 60 + local.getUTCMinutes() };
}

/** azimuth: degrees from north, clockwise. altitude: degrees above the horizon. */
export function sunAt(place: Place, date: string, minutes: number): { azimuth: number; altitude: number } {
  return getPosition(localTime(date, minutes, place.timezone), place.lat, place.lon);
}

export type SunPart = "morning" | "midday" | "afternoon" | "evening";
export type SunTimes = { spans: { from: number; to: number }[]; minutes: number; parts: SunPart[] };

const STEP = 5;
const PARTS: [SunPart, number, number][] = [
  ["morning", 0, 11 * 60], ["midday", 11 * 60, 14 * 60], ["afternoon", 14 * 60, 17 * 60], ["evening", 17 * 60, 24 * 60],
];

/** The sun for each step of the day. Make it one time, and use it for all rooms. */
export function sunDay(place: Place, date: string) {
  return Array.from({ length: (24 * 60) / STEP }, (_, i) => ({ minutes: i * STEP, ...sunAt(place, date, i * STEP) }));
}

/**
 * Direct sun through the windows. An estimate: it does not include the shadow of
 * nearby buildings, and it ignores sun that only touches the glass (less than 6 degrees).
 */
export function roomSun(
  level: Level, r: Room, sharedSides: Side[], northDeg: number, day: ReturnType<typeof sunDay>,
): SunTimes {
  const windows = openingsOf(level, r, sharedSides)
    .filter((o) => o.kind === "window" && o.toOutside)
    .map((o) => sideBearing(o.side, northDeg));
  const spans: SunTimes["spans"] = [];
  for (const sun of day) {
    if (sun.altitude <= 0 || !windows.some((w) => angleBetween(w, sun.azimuth) < 84)) continue;
    const last = spans.at(-1);
    if (last?.to === sun.minutes) last.to += STEP;
    else spans.push({ from: sun.minutes, to: sun.minutes + STEP });
  }
  const parts = PARTS.filter(
    ([, from, to]) => spans.reduce((sum, s) => sum + Math.max(0, Math.min(s.to, to) - Math.max(s.from, from)), 0) >= 30,
  ).map(([name]) => name);
  return { spans, minutes: spans.reduce((sum, s) => sum + s.to - s.from, 0), parts };
}

/** The darkest minute, the minute when a low sun shines most directly into the room, and the wall of that window. */
export function dayAndNight(level: Level, r: Room, sharedSides: Side[], northDeg: number, day: ReturnType<typeof sunDay>) {
  const sides = openingsOf(level, r, sharedSides).filter((o) => o.kind === "window" && o.toOutside).map((o) => o.side);
  // A person sees the sun through a window only when it is low.
  const [best] = day.filter((s) => s.altitude >= 6 && s.altitude < 16)
    .flatMap((s) => sides.map((side) => ({ minutes: s.minutes, side, off: angleBetween(sideBearing(side, northDeg), s.azimuth) })))
    .filter((s) => s.off < 60).sort((a, b) => a.off - b.off);
  const highest = day.reduce((a, b) => (b.altitude > a.altitude ? b : a));
  return {
    day: best?.minutes ?? highest.minutes, side: best?.side,
    night: day.reduce((a, b) => (b.altitude < a.altitude ? b : a)).minutes,
  };
}

/** The solstices and the March equinox. No season names, because seasons differ between countries. */
export const sunDates = (year: number) => ({
  june: `${year}-06-21`, equinox: `${year}-03-20`, december: `${year}-12-21`,
});
