// The rules of the Today page. No screen code, so the tests can run them.
import type { Lead } from "@/api";

/** A planned call shows from this many days before it. */
export const CALL_DAYS = 7;

/** The planned calls of this week, the earliest first. A late one stays until somebody changes the lead. */
export function callsDue<T extends Pick<Lead, "call_at">>(leads: T[], now = new Date()): T[] {
  const end = new Date(now.getFullYear(), now.getMonth(), now.getDate() + CALL_DAYS + 1);
  return leads
    .filter((lead) => lead.call_at && new Date(lead.call_at) < end)
    .sort((a, b) => Date.parse(a.call_at!) - Date.parse(b.call_at!));
}

/** The call is today or was before today. */
export function isDue(callAt: string, now = new Date()): boolean {
  return new Date(callAt) < new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
}

/** Every lead that is not booked yet. */
export function openLeads(counts: Record<string, number>): number {
  return Object.entries(counts).reduce((sum, [status, count]) => (status === "booked" ? sum : sum + count), 0);
}
