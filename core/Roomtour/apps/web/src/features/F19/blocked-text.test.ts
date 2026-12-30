import assert from "node:assert/strict";
import { test } from "node:test";
import { blockedText } from "./blocked-text.ts";

test("a person of a business is told to ask the owner", () => {
  for (const role of ["admin", "architect", "executive", "agent"] as const) {
    assert.match(blockedText(role), /Ask the owner of your business/);
  }
});

test("a person with no owner above them is not told to ask the owner", () => {
  assert.equal(blockedText("owner"), "You are signed in as Owner.");
  assert.equal(blockedText("individual"), "You are signed in as Individual.");
  assert.equal(blockedText("platform_admin"), "You are signed in as Room Tour 3D admin.");
});
