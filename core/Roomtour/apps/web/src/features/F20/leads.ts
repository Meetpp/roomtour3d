// The rules of the two forms. No screen code, so the tests can run them.
// The API checks the same rules again.
import { parsePhoneNumberFromString, type CountryCode } from "libphonenumber-js/max";
import { addYears, format, parseISO } from "date-fns";
import type { Lead, LeadStatus } from "@/api";

export const STATUSES = ["new", "discussion", "hold", "issue", "call_again", "booked"] as const satisfies LeadStatus[];

/** `country` is an ISO code, for example IN. It is used for a phone number that does not start with "+". */
export type InterestForm = { name: string; email: string; phone: string; country: string; agreed: boolean };
export type FormErrors = Partial<Record<"name" | "phone", "missing" | "wrong"> & { email: true; agreed: true }>;

export const NAME_MAX = 100;
export const EMAIL_MAX = 254;
export const PHONE_MAX = 20;
export const NOTE_MAX = 500;

/**
 * The number with its country code, for example +919876543210. Null when that country has no such number.
 * The "max" data knows the real numbers, as the API does. The "min" data checks only the length.
 */
export function internationalPhone(phone: string, country: string): string | null {
  const number = parsePhoneNumberFromString(phone.trim(), { defaultCountry: country as CountryCode, extract: false });
  return number?.isValid() ? number.number : null;
}

/** A saved number as a person types it: +919876543210 is India and 098765 43210. A number that we cannot read stays as it is. */
export function splitPhone(saved: string): { country: string; phone: string } {
  const number = parsePhoneNumberFromString(saved);
  return number?.country && number.isValid()
    ? { country: number.country, phone: number.formatNational() }
    : { country: "", phone: saved };
}

const EMAIL = /^[\w%+-]+(\.[\w%+-]+)*@([a-z\d]([a-z\d-]*[a-z\d])?\.)+[a-z]{2,}$/i;

export function checkInterest(form: InterestForm): FormErrors {
  const email = form.email.trim();
  const phone = form.phone.trim();
  const errors: FormErrors = {};
  if (!form.name.trim()) errors.name = "missing";
  else if ((form.name.match(/\p{L}/gu) ?? []).length < 2) errors.name = "wrong";
  // The team calls the buyer, so only the email is optional.
  if (!phone) errors.phone = "missing";
  else if (!internationalPhone(phone, form.country)) errors.phone = "wrong";
  if (email && !EMAIL.test(email)) errors.email = true;
  if (!form.agreed) errors.agreed = true;
  return errors;
}

/** `date` and `time` are for the next call, `bookedOn` for the booking. All are local, as the inputs give them: "2026-12-27" and "11:00". */
export type StatusChange = { status: LeadStatus; date: string; time: string; bookedOn: string; note: string };

/** The form of a lead before anybody changes it. */
export function startOf(lead: Lead, today: string): StatusChange {
  // The API gives a moment with a time zone. The inputs need local time.
  const callAt = lead.call_at ? parseISO(lead.call_at) : null;
  return {
    status: lead.status,
    date: callAt ? format(callAt, "yyyy-MM-dd") : "",
    time: callAt ? format(callAt, "HH:mm") : "",
    bookedOn: lead.booked_on ?? today,
    note: "",
  };
}

/** The last day for a call or a booking. A later one is a typing mistake, such as the year 9999. */
export const lastDay = (now: string) => format(addYears(parseISO(now), 1), "yyyy-MM-dd");

// A year can have more than 4 digits in the input. Some browsers cannot read that date, so it counts as too late.
const isAfterLastDay = (date: string, now: string) => !(new Date(date) <= new Date(lastDay(now)));

/** Returns the field that is missing or wrong, or null when the change is fine. */
export function checkChange(change: StatusChange, now: string): "date" | "time" | "past" | "far" | null {
  if (change.status === "booked") {
    if (!change.bookedOn) return "date";
    if (isAfterLastDay(change.bookedOn, now)) return "far";
  }
  if (change.status === "call_again") {
    if (!change.date) return "date";
    if (isAfterLastDay(change.date, now)) return "far";
    if (!change.time) return "time";
    if (`${change.date}T${change.time}` < now) return "past";
  }
  return null;
}

export type LeadFilter = { search: string; status: LeadStatus | "" };

/** Every word must be in the name, the contact, the home or the team member. A phone number also matches without spaces. */
export function matchesFilter(lead: Lead, homeName: string, { search, status }: LeadFilter): boolean {
  if (status && lead.status !== status) return false;
  const text = [lead.name, lead.email, lead.phone, homeName, lead.owner].filter(Boolean).join(" ").toLowerCase();
  const digits = (value: string) => value.replace(/[\s().-]/g, "");
  const wanted = search.trim().toLowerCase();
  const number = digits(wanted);
  if (/^\+?\d{3,}$/.test(number) && digits(lead.phone ?? "").includes(number)) return true;
  return wanted.split(/\s+/).every((word) => text.includes(word));
}
