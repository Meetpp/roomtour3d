import assert from "node:assert/strict";
import { test } from "node:test";
import { isMissingPart, loadsAgain } from "./old-page.ts";

const missing = Object.assign(new Error("Failed to load chunk /_next/static/chunks/0a1b.js from module 42"), { name: "ChunkLoadError" });
const now = 1_000_000;

test("a file of the app that is not on the server any more is a missing part", () => {
  assert.ok(isMissingPart(missing));
  // The words of Chrome, Firefox and Safari for a module.
  assert.ok(isMissingPart(new TypeError("Failed to fetch dynamically imported module: https://x/y.js")));
  assert.ok(isMissingPart(new TypeError("error loading dynamically imported module: https://x/y.js")));
  assert.ok(isMissingPart(new TypeError("Importing a module script failed.")));
});

test("a mistake in the code is not a missing part", () => {
  assert.ok(!isMissingPart(new TypeError("Cannot read properties of undefined (reading 'rooms')")));
  assert.ok(!isMissingPart("text"));
  assert.ok(!isMissingPart(undefined));
});

test("a page from before a deployment loads again by itself, one time", () => {
  assert.ok(loadsAgain(missing, { online: true, last: null, now }));
  assert.ok(!loadsAgain(missing, { online: true, last: now - 5_000, now }), "it must never load again and again");
  assert.ok(loadsAgain(missing, { online: true, last: now - 3_600_000, now }), "the next deployment comes later");
});

test("with no connection, or after a mistake in the code, the person decides", () => {
  assert.ok(!loadsAgain(missing, { online: false, last: null, now }));
  assert.ok(!loadsAgain(new Error("other"), { online: true, last: null, now }));
});
