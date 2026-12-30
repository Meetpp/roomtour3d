import assert from "node:assert/strict";
import { test } from "node:test";
import type { PlanReading, ReadingCompany } from "@/api";
import { bodyOf, choices, defaults, draftOf, isChanged } from "./draft.ts";

const company = (id: string, more: Partial<ReadingCompany> = {}): ReadingCompany => ({
  id, name: id.toUpperCase(), maker: `Maker ${id}`, hasKey: true, hasSpareKey: false, keyLost: false, model: null, label: null, shown: true,
  ready: false, testedModel: null, lastOkAt: null, lastError: null, lastErrorAt: null, ...more,
});

const saved: PlanReading = {
  canSaveKeys: true, mode: "ai", company: "a",
  companies: [
    company("a", { model: "m-1", testedModel: "m-1", ready: true, label: "Best" }),
    company("b", { model: "m-2" }),
    company("c", { shown: false }),
  ],
};

test("a draft starts as what is saved, with no change", () => {
  const draft = draftOf(saved);
  assert.deepEqual([draft.mode, draft.company], ["ai", "a"]);
  assert.deepEqual(draft.companies.b, { model: "m-2", label: "", shown: true });
  assert.equal(isChanged(draft, saved), false);
});

test("each kind of change counts, and going back does not", () => {
  const draft = draftOf(saved);
  const change = (more: object) => ({ ...draft, companies: { ...draft.companies, b: { ...draft.companies.b, ...more } } });
  assert.equal(isChanged({ ...draft, mode: "engine" }, saved), true);
  assert.equal(isChanged({ ...draft, company: "b" }, saved), true);
  for (const more of [{ model: "m-3" }, { label: "x" }, { shown: false }]) assert.equal(isChanged(change(more), saved), true);
  assert.equal(isChanged(change({ label: "  " }), saved), false);
  assert.equal(isChanged(change({ model: "m-2" }), saved), false);
});

test("the defaults are the engine and empty cards", () => {
  const draft = defaults(saved);
  assert.deepEqual([draft.mode, draft.company], ["engine", null]);
  for (const id of ["a", "b", "c"]) assert.deepEqual(draft.companies[id], { model: "", label: "", shown: true });
});

test("the list of AIs has only the shown ones, with a name, and ready follows the model of the draft", () => {
  const draft = draftOf(saved);
  assert.deepEqual(choices(draft, saved), [
    { id: "a", label: "Best", ready: true },
    { id: "b", label: "Maker b - m-2", ready: false },
  ]);
  draft.companies.a = { model: "m-9", label: "", shown: true };
  draft.companies.c = { model: "", label: "", shown: true };
  assert.deepEqual(choices(draft, saved), [
    { id: "a", label: "Maker a - m-9", ready: false },
    { id: "b", label: "Maker b - m-2", ready: false },
    { id: "c", label: "Maker c", ready: false },
  ]);
});

test("a saved model stays ready after a test of a different model", () => {
  const other = { ...saved, companies: [{ ...saved.companies[0], testedModel: "m-5" }] };
  const draft = draftOf(other);
  assert.equal(choices(draft, other)[0].ready, true);
  draft.companies.a = { ...draft.companies.a, model: "m-5" };
  assert.equal(choices(draft, other)[0].ready, true);
});

test("the body for the API has null for an empty text", () => {
  assert.deepEqual(bodyOf(draftOf(saved)), {
    mode: "ai", company: "a",
    companies: [
      { id: "a", model: "m-1", label: "Best", shown: true },
      { id: "b", model: "m-2", label: null, shown: true },
      { id: "c", model: null, label: null, shown: false },
    ],
  });
});
