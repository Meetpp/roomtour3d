import assert from "node:assert/strict";
import { test } from "node:test";
import { blocksOf, format, linkIn } from "./policy-text.ts";

const plain = (text: string) => [{ text, bold: false }];

test("the text becomes headings, paragraphs and lists", () => {
  assert.deepEqual(blocksOf("# One\n\nFirst line\nsecond line\n\n### Small\n- A\n- B\n\n1. X\n2. Y"), [
    { kind: "heading", level: 2, parts: plain("One") },
    { kind: "paragraph", parts: plain("First line second line") },
    { kind: "heading", level: 3, parts: plain("Small") },
    { kind: "list", ordered: false, items: [plain("A"), plain("B")] },
    { kind: "list", ordered: true, items: [plain("X"), plain("Y")] },
  ]);
});

test("a list needs no empty line before or after it, and * works too", () => {
  assert.deepEqual(blocksOf("We save:\n* A\n* B\nNothing more."), [
    { kind: "paragraph", parts: plain("We save:") },
    { kind: "list", ordered: false, items: [plain("A"), plain("B")] },
    { kind: "paragraph", parts: plain("Nothing more.") },
  ]);
});

test("a long list item can go on in the next line", () => {
  assert.deepEqual(blocksOf("- One\n  and more\n- Two"), [
    { kind: "list", ordered: false, items: [plain("One and more"), plain("Two")] },
  ]);
});

test("bold is between two pairs of stars", () => {
  assert.deepEqual(blocksOf("We **never** sell it. 2 ** 3"), [
    {
      kind: "paragraph",
      parts: [
        { text: "We ", bold: false },
        { text: "never", bold: true },
        { text: " sell it. 2 ** 3", bold: false },
      ],
    },
  ]);
});

test("a line that only looks like a mark stays text", () => {
  assert.deepEqual(blocksOf("#hash\n\n-5 degrees\n\n2026. A year"), [
    { kind: "paragraph", parts: plain("#hash") },
    { kind: "paragraph", parts: plain("-5 degrees") },
    { kind: "paragraph", parts: plain("2026. A year") },
  ]);
  assert.deepEqual(blocksOf(" \n\n"), []);
});

test("the words Privacy Policy in the sentence become the link", () => {
  assert.deepEqual(linkIn("I agree to the Privacy Policy of Room Tour 3D"), {
    before: "I agree to the ", link: "Privacy Policy", after: " of Room Tour 3D",
  });
  assert.deepEqual(linkIn("privacy policy: yes"), { before: "", link: "privacy policy", after: ": yes" });
  assert.equal(linkIn("I agree"), null);
});

test("the toolbar puts a mark on the selected text, and takes it away again", () => {
  assert.deepEqual(format("We never sell", 3, 8, "bold"), { text: "We **never** sell", start: 5, end: 10 });
  assert.deepEqual(format("We **never** sell", 5, 10, "bold"), { text: "We never sell", start: 3, end: 8 });
  // Nothing is selected: the cursor stands between the stars.
  assert.deepEqual(format("We ", 3, 3, "bold"), { text: "We ****", start: 5, end: 5 });
});

test("a heading or a list works on the full lines of the selection", () => {
  assert.deepEqual(format("One\nTwo\nThree", 5, 6, "heading"), { text: "One\n## Two\nThree", start: 4, end: 10 });
  assert.deepEqual(format("One\n## Two\nThree", 6, 6, "heading"), { text: "One\nTwo\nThree", start: 4, end: 7 });
  assert.deepEqual(format("One\nTwo\n\nThree", 0, 14, "list"), { text: "- One\n- Two\n\n- Three", start: 0, end: 20 });
  assert.deepEqual(format("- One\n- Two", 0, 11, "list"), { text: "One\nTwo", start: 0, end: 7 });
  // A heading becomes a list item, never both.
  assert.deepEqual(format("## One", 0, 0, "list"), { text: "- One", start: 0, end: 5 });
});
