/** Reads a duration token in ms, so the chart animation uses the same number as the rest of the app. */
export function readDuration(token: string): number {
  if (typeof document === "undefined") return 0;
  const value = getComputedStyle(document.documentElement).getPropertyValue(token).trim();
  const parsed = parseFloat(value);
  if (Number.isNaN(parsed)) return 0;
  return value.endsWith("ms") ? parsed : parsed * 1000;
}
