import assert from "node:assert/strict";
import { test } from "node:test";
import { isAboutYou } from "./signup-step.ts";

test("a refusal of step 1 goes back to step 1", () => {
  assert.ok(isAboutYou(409, "An account with this email exists. Sign in instead."));
  assert.ok(isAboutYou(400, "Use at least one letter, one number and one symbol in the password."));
  assert.ok(isAboutYou(400, "Check the email address."));
  assert.ok(isAboutYou(400, "Enter the name."));
});

test("a refusal of step 2 stays on step 2", () => {
  assert.ok(!isAboutYou(409, "The privacy policy changed. Read it and accept it again."));
  assert.ok(!isAboutYou(409, "Accept the privacy policy first."));
  assert.ok(!isAboutYou(400, "Enter the name of a city."));
  assert.ok(!isAboutYou(400, "Enter your business name."));
  assert.ok(!isAboutYou(400, "Enter a real phone number of the country that you chose, or start with + and the country code."));
  assert.ok(!isAboutYou(429, "Too many requests. Wait a minute and try again."));
});
