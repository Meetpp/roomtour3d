import assert from "node:assert/strict";
import { test } from "node:test";
import { loginPath, safeNext } from "./next-path.ts";

test("a page of our site passes, with its query and its place", () => {
  assert.equal(safeNext("/leads"), "/leads");
  assert.equal(safeNext("/projects/1/people?tab=a&b=c#top"), "/projects/1/people?tab=a&b=c#top");
});

test("an address of another site is refused", () => {
  for (const bad of [
    null, "", "leads", "https://evil.example", "//evil.example", "/\\evil.example", "/\\/evil.example",
    "/.//evil.example", "/a/..//evil.example", "/\t/evil.example", "/\n/evil.example", "javascript:alert(1)", " //evil.example",
  ]) {
    assert.equal(safeNext(bad), null, JSON.stringify(bad));
  }
});

test("nobody returns to the sign-in pages", () => {
  assert.equal(safeNext("/login?next=/login"), null);
  assert.equal(safeNext("/signup"), null);
});

test("the sign-in page keeps the page and says that the session ended", () => {
  assert.equal(loginPath("/", false), "/login");
  assert.equal(loginPath("/leads?id=1", false), "/login?next=%2Fleads%3Fid%3D1");
  assert.equal(loginPath("/", true), "/login?ended=1");
  assert.equal(loginPath("/leads", true), "/login?next=%2Fleads&ended=1");
});
