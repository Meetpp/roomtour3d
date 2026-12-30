import assert from "node:assert/strict";
import { test } from "node:test";
import { linkRef, readConsent, setConsent, visitOf, visitorId } from "./tracking.ts";

const ref = "aade5b37-052e-4ae9-86e1-b2022443bdfe";

test("F13: a refresh keeps the visit, another day, link or home makes a new one", () => {
  const first = visitOf({ home_id: "flat-london", ref }, "2026-12-25");
  assert.deepEqual(visitOf({ home_id: "flat-london", ref }, "2026-12-25"), first);
  const next = [
    visitOf({ home_id: "flat-london", ref: null }, "2026-12-25"),
    visitOf({ home_id: "bungalow-ahmedabad", ref }, "2026-12-25"),
    visitOf({ home_id: "flat-london", ref }, "2026-12-26"),
    visitOf({ link: "RAV-7K2P.abc" }, "2026-12-25"),
  ];
  assert.equal(new Set([first, ...next].map((v) => v.visit_id)).size, 5);
  assert.equal(new Set([first, ...next].map((v) => v.visitor_id)).size, 1);
});

test("F13: a broken link code counts as no code", () => {
  assert.equal(linkRef(`?ref=${ref}`), ref);
  assert.equal(linkRef("?ref=x"), null);
  assert.equal(linkRef(""), null);
});

test("F13: there is no visitor ID for the form before the visitor agrees", () => {
  assert.equal(readConsent(), null);
  assert.equal(visitorId(), null);
  setConsent("no");
  assert.equal(visitorId(), null);
  setConsent("yes");
  assert.match(visitorId()!, /^[0-9a-f-]{36}$/);
});
