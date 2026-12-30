import { format, parseISO } from "date-fns";
import type { Billing, Currency, ItemValues, Me, PayerType } from "@/api";

/** Who pays: a person who works alone, or the owner and the admins of an approved business. The API checks it again. */
export function canPay(me: Me | null | undefined): boolean {
  if (me?.role === "individual") return true;
  return (me?.role === "owner" || me?.role === "admin") && me.organization?.status === "approved";
}

/** A plan or credits that this person paid for and can still use. */
export const hasPaidThings = ({ plan, credits, payments }: Pick<Billing, "plan" | "credits" | "payments">) =>
  plan.state === "active" || (credits.extra > 0 && payments.some(({ invoice }) => invoice?.kind === "pack"));

export const day = (value: string) => format(parseISO(value), "d MMM yyyy");

const DOLLARS: Currency = { code: "USD", decimals: 2 };

/** No currency: the API did not get the currencies yet, so its prices are in US dollars. */
export const isDollars = ({ code }: Currency = DOLLARS) => code === DOLLARS.code;

/** `amount` is in the smallest unit, for example cents. A whole amount shows no decimals. */
export function money(amount: number, { code, decimals }: Currency = DOLLARS): string {
  const unit = 10 ** decimals;
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: code,
    minimumFractionDigits: amount % unit === 0 ? 0 : decimals,
    maximumFractionDigits: decimals,
  }).format(amount / unit);
}

/** INR is "Indian Rupee". */
export const currencyName = ({ code }: Currency): string =>
  new Intl.DisplayNames(["en"], { type: "currency" }).of(code) ?? code;

/** The two values that the Room Tour 3D admin can change. */
export const VALUES = ["price", "credits"] as const;
export type ValueName = (typeof VALUES)[number];

export const showValue = (item: ItemValues, name: ValueName) =>
  name === "price" ? money(item.price) : item.credits.toLocaleString("en-US");

/** What a person typed, with a point or a comma before the cents: 4.50 or 4,50. The form refuses 1,000 before this. */
export const typedNumber = (text: string) => Number(text.trim().replace(",", "."));

/** The names in `next` that have another value than in `old`. */
export const differences = <Name extends string>(
  old: Partial<Record<Name, number>>,
  next: Partial<Record<Name, number>>,
) => (Object.keys(next) as Name[]).filter((name) => old[name] !== next[name]);

/** The order on the page of the Room Tour 3D admin. */
export const PAYERS: PayerType[] = ["individual", "enterprise"];

/** The months that a person typed. Null: not a whole number from 1 to `most`. */
export function typedMonths(text: string, most: number): number | null {
  const months = /^\d+$/.test(text.trim()) ? Number(text) : 0;
  return months >= 1 && months <= most ? months : null;
}
