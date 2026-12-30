import assert from "node:assert/strict";
import { test } from "node:test";
import type { Me, Role } from "@/api";
import { canPay, currencyName, differences, hasPaidThings, isDollars, money, showValue, typedMonths, typedNumber } from "./billing.ts";

const person = (role: Role, status?: "pending" | "approved"): Me => ({
  id: "1",
  name: "Sample",
  email: "sample@example.com",
  role,
  organization: status ? { id: "1", name: "Sample", status, reason: null } : null,
  organizations: [],
});

test("F22: only a payer sees the page", () => {
  assert.equal(canPay(person("individual")), true);
  assert.equal(canPay(person("owner", "approved")), true);
  assert.equal(canPay(person("admin", "approved")), true);
  assert.equal(canPay(person("owner", "pending")), false);
  assert.equal(canPay(person("agent", "approved")), false);
  assert.equal(canPay(person("platform_admin")), false);
  assert.equal(canPay(null), false);
});

test("F22: prices show in US dollars, or in the currency of the payer", () => {
  // A space in a price never breaks the line.
  const show = (amount: number, code: string, decimals: number) =>
    money(amount, { code, decimals }).replaceAll("\u00a0", " ");
  assert.equal(money(123400), "$1,234");
  assert.equal(money(550), "$5.50");
  assert.equal(show(41147, "INR", 2), "₹411.47");
  assert.equal(show(766, "JPY", 0), "¥766");
  assert.equal(show(1650, "KWD", 3), "KWD 1.650");
  assert.equal(show(5000, "KWD", 3), "KWD 5");
  // A browser does not show the decimals of these two by itself.
  assert.equal(show(7072350, "IQD", 3), "IQD 7,072.350");
  assert.equal(show(57372, "RSD", 2), "RSD 573.72");
  assert.equal(currencyName({ code: "INR", decimals: 2 }), "Indian Rupee");
  assert.equal(isDollars({ code: "INR", decimals: 2 }), false);
});

test("F22: the page also works with an API that did not get the currencies yet", () => {
  assert.equal(isDollars(undefined), true);
  assert.equal(money(5900, undefined), "$59");
});

test("F22: a price change names only the values that are different", () => {
  const old = { credits: 1000, price: 5900 };
  const next = { credits: 1000, price: 6900 };
  assert.deepEqual(differences(old, next), ["price"]);
  assert.deepEqual(differences(old, old), []);
  assert.equal(showValue(next, "price"), "$69");
  assert.equal(showValue(old, "credits"), "1,000");
});

test("F22: a change of credits names only the payers that are different, also when it becomes free", () => {
  assert.deepEqual(differences({ individual: 10, enterprise: 0 }, { individual: 0, enterprise: 0 }), ["individual"]);
  assert.deepEqual(differences({ enterprise: 50 }, { enterprise: 60 }), ["enterprise"]);
});

test("F22: the cents of a price can follow a point or a comma", () => {
  assert.equal(typedNumber("4.50"), 4.5);
  assert.equal(typedNumber("4,50"), 4.5);
  assert.equal(typedNumber(" 1000 "), 1000);
});

test("a person who paid gets a warning before they join a business", () => {
  const pack = { invoice: { kind: "pack" } } as never;
  const has = (state: "none" | "active" | "ended", extra: number, payments: never[] = []) =>
    hasPaidThings({ plan: { name: "Individual", state, ends_at: null }, credits: { total: extra, plan: 0, extra, level: "ok" }, payments });
  assert.equal(has("none", 150), false); // Only the free credits.
  assert.equal(has("ended", 150), false);
  assert.equal(has("active", 0), true);
  assert.equal(has("none", 650, [pack]), true);
  assert.equal(has("none", 0, [pack]), false);
});

test("the months are a whole number from 1 to the limit", () => {
  for (const [text, months] of [["1", 1], [" 3 ", 3], ["12", 12], ["012", 12]] as const) assert.equal(typedMonths(text, 12), months);
  for (const text of ["", "0", "13", "-1", "1.5", "2e0", "two"]) assert.equal(typedMonths(text, 12), null);
});
