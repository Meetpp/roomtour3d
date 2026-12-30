import assert from "node:assert/strict";
import { test } from "node:test";
import type { Lead } from "@/api";
import { checkChange, checkInterest, internationalPhone, matchesFilter, splitPhone, startOf } from "./leads.ts";

const form = { name: "Sample", email: "", phone: "+91 98765 43210", country: "IN", agreed: true };

test("F20: the form needs a name and a phone number", () => {
  assert.deepEqual(checkInterest(form), {});
  assert.deepEqual(checkInterest({ ...form, agreed: false }), { agreed: true });
  assert.deepEqual(checkInterest({ ...form, email: "one@buyer.example" }), {});
  assert.deepEqual(checkInterest({ ...form, name: " ", phone: "" }), { name: "missing", phone: "missing" });
  assert.deepEqual(checkInterest({ ...form, email: "one@buyer.example", phone: " " }), { phone: "missing" });
  for (const name of ["Jo", "प्रिया", "O'Neil", "Li Wei"]) assert.deepEqual(checkInterest({ ...form, name }), {}, name);
  for (const name of ["d", "12", "D.", "--"]) assert.deepEqual(checkInterest({ ...form, name }), { name: "wrong" }, name);
  for (const phone of ["9876543210", "098765 43210", "919876543210", "+442079460555", "+1 (202) 555-0123"]) assert.deepEqual(checkInterest({ ...form, phone }), {}, phone);
  for (const phone of ["12ab", "232322434", "1111111111", "98765+43210", "0000000000", "+0123456789", "+1234567", "+1234567890123456"])
    assert.deepEqual(checkInterest({ ...form, phone }), { phone: "wrong" }, phone);
  // Each country has its own length, so the same digits can be wrong in another one.
  assert.deepEqual(checkInterest({ ...form, phone: "6123 4567" }), { phone: "wrong" });
  for (const [country, phone, full] of [["GB", "020 7946 0555", "+442079460555"], ["SG", "6123 4567", "+6561234567"], ["AE", "050 123 4567", "+971501234567"]]) {
    assert.deepEqual(checkInterest({ ...form, phone, country }), {}, country);
    assert.equal(internationalPhone(phone, country), full);
  }
  for (const email of ["a.b+c@buyer.co.in", "ONE@Buyer.example"]) assert.deepEqual(checkInterest({ ...form, email }), {}, email);
  for (const email of ["one", "one@buyer", "one@buyer.", "one@.com", "a b@buyer.com", "a..b@buyer.com", "one@buyer..com", "one@buyer.c"])
    assert.deepEqual(checkInterest({ ...form, email }), { email: true }, email);
});

test("F20: call again needs a date and a time in the future, booked needs a date", () => {
  const now = "2026-12-25T10:00";
  const change = { date: "", time: "", bookedOn: "", note: "" };
  assert.equal(checkChange({ ...change, status: "hold" }, now), null);
  assert.equal(checkChange({ ...change, status: "booked" }, now), "date");
  assert.equal(checkChange({ ...change, status: "call_again", date: "2026-12-27" }, now), "time");
  assert.equal(checkChange({ ...change, status: "call_again", date: "2026-12-24", time: "11:00" }, now), "past");
  assert.equal(checkChange({ ...change, status: "call_again", date: "2026-12-27", time: "11:00" }, now), null);
  assert.equal(checkChange({ ...change, status: "call_again", date: "9999-12-27", time: "11:00" }, now), "far");
  assert.equal(checkChange({ ...change, status: "booked", bookedOn: "20261-12-27" }, now), "far");
  assert.equal(checkChange({ ...change, status: "booked", bookedOn: "2027-12-25" }, now), null);
});

test("F20: the booking date starts with today, never with the date of the call", () => {
  const lead = { status: "call_again", call_at: "2026-12-28T05:30:00Z", booked_on: null } as Lead;
  const form = startOf(lead, "2026-12-25");
  assert.equal(form.bookedOn, "2026-12-25");
  assert.ok(form.date && form.time);
  assert.equal(startOf({ ...lead, status: "booked", call_at: null, booked_on: "2026-12-20" }, "2026-12-25").bookedOn, "2026-12-20");
});

test("F20: the search finds a name, a contact, a home or a person, and joins the status", () => {
  const lead = { name: "Priya Shah", email: "priya@buyer.example", phone: "+91 98765 43210", owner: "Sample Ravi", status: "new" } as Lead;
  const finds = (search: string, status: Lead["status"] | "" = "") => matchesFilter(lead, "Riverside flat", { search, status });
  for (const search of ["", "  ", "priya", "SHAH", "ravi priya", "buyer.example", "riverside", "9876543210", "98765 432", "+9198765"]) assert.ok(finds(search), search);
  for (const search of ["meera", "priya meera", "11111"]) assert.ok(!finds(search), search);
  assert.ok(finds("priya", "new"));
  assert.ok(!finds("priya", "booked"));
});

test("F20: a saved number is split into its country and its digits", () => {
  assert.deepEqual(splitPhone("+447400123456"), { country: "GB", phone: "07400 123456" });
  assert.deepEqual(splitPhone("+91 98765 43210"), { country: "IN", phone: "098765 43210" });
  assert.deepEqual(splitPhone("12"), { country: "", phone: "12" });
  assert.deepEqual(splitPhone(""), { country: "", phone: "" });
  assert.equal(internationalPhone(splitPhone("+447400123456").phone, "GB"), "+447400123456");
});
