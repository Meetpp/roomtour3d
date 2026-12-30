import { t, type MessageKey } from "@/messages";
import type { SunTimes } from "./sun";
import type { Direction } from "./vastu";

export { temperature } from "./temperature";

export type Units = "metric" | "imperial";
const FOOT = 0.3048;

export function length(metres: number, units: Units): string {
  if (units === "metric") return `${metres.toFixed(2)} m`;
  const inches = Math.round(metres / 0.0254);
  return `${Math.floor(inches / 12)}′ ${inches % 12}″`;
}
export const roomSize = (r: { w: number; d: number }, units: Units) =>
  units === "metric" ? `${+r.w.toFixed(2)} × ${+r.d.toFixed(2)} m` : `${length(r.w, units)} × ${length(r.d, units)}`;
export const lengthUnit = (units: Units) => (units === "metric" ? "m" : "ft");
export const toInput = (metres: number, units: Units) => String(+(units === "metric" ? metres : metres / FOOT).toFixed(2));
export const fromInput = (value: string, units: Units) => Number(value) * (units === "metric" ? 1 : FOOT);

export const speed = (kmh: number, units: Units) =>
  units === "metric" ? `${Math.round(kmh)} km/h` : `${Math.round(kmh / 1.609)} mph`;
export const rainfall = (mm: number, units: Units) => (units === "metric" ? `${mm} mm` : `${(mm / 25.4).toFixed(1)} in`);

export const clock = (minutes: number) =>
  new Date(Date.UTC(2000, 0, 1, 0, minutes)).toLocaleTimeString("en", { timeZone: "UTC", hour: "numeric", minute: "2-digit" });
export const monthName = (month: number, style: "short" | "long" = "short") =>
  new Date(Date.UTC(2000, month - 1, 1)).toLocaleDateString("en", { timeZone: "UTC", month: style });
export const money = (amount: number, currency: string) =>
  new Intl.NumberFormat("en", { style: "currency", currency, maximumFractionDigits: 0 }).format(amount);

export const directionName = (d: Direction) => t(`direction.${d}`);
export const sentence = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

export const sunSpans = (sun: SunTimes) => sun.spans.map((s) => `${clock(s.from)} to ${clock(s.to)}`).join(", ");
export function sunLabel({ minutes, parts }: SunTimes): string {
  if (!minutes) return t("sun.none");
  if (!parts.length) return t("sun.part.short");
  if (parts.length === 1) return t(`sun.part.${parts[0]}`);
  if (parts.includes("morning") && parts.length > 2) return t("sun.part.most");
  const [first, second] = parts.slice(-2);
  return sentence(t("sun.part.and", {
    first: t(`sun.word.${first}` as MessageKey), second: t(`sun.word.${second}` as MessageKey),
  }));
}
