import type { BookingRow, PlanRoom } from "@/api";

/**
 * The moment as the buyer saw it: in the time zone of the confirmation. Without one: of this device.
 * The style of the leads: "26 Dec 2026, 01:30".
 */
export function momentText(value: string, timeZone?: string | null) {
  const parts = new Intl.DateTimeFormat("en", {
    day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
    timeZone: timeZone ?? undefined,
  }).formatToParts(new Date(value));
  const of = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value ?? "";
  return `${of("day")} ${of("month")} ${of("year")}, ${of("hour")}:${of("minute")}`;
}

/** False for an L shape: its width times its depth is more than its area. */
export function isRectangle(room: Pick<PlanRoom, "corners">) {
  const xs = room.corners.map(([x]) => x);
  const ys = room.corners.map(([, y]) => y);
  const box = (Math.max(...xs) - Math.min(...xs)) * (Math.max(...ys) - Math.min(...ys));
  return areaOf(room) > box * 0.98;
}

/** Square metres of any shape with straight walls. */
export const areaOf = ({ corners }: Pick<PlanRoom, "corners">) =>
  Math.abs(
    corners.reduce((sum, [x1, y1], n) => {
      const [x2, y2] = corners[(n + 1) % corners.length];
      return sum + x1 * y2 - x2 * y1;
    }, 0),
  ) / 2;

/** Words for the state always go with the colour. */
export const STATUS_CLASS: Record<BookingRow["status"], string> = {
  builder: "bg-warning/15 text-warning",
  buyer: "bg-warning/15 text-warning",
  confirmed: "bg-success/15 text-success",
};
