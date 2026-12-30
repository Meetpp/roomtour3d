import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { en } from "./en.ts";
import { ar } from "./ar.ts";
import { es } from "./es.ts";
import { START_SCRIPT, accountLanguage, directionOf, speak, spoken } from "./language.ts";
import { translated } from "./translated.ts";

/** Runs the script of the first moment of a page, in a pretended browser. */
function start(saved: string | null, languages: string[], storageWorks = true) {
  const root = { lang: "en", dir: "", style: { visibility: "" } };
  const localStorage = {
    getItem: () => {
      if (!storageWorks) throw new Error("off");
      return saved;
    },
  };
  new Function("document", "localStorage", "navigator", "setTimeout", START_SCRIPT)(
    { documentElement: root }, localStorage, { languages }, () => 0,
  );
  return root;
}

test("the first visit uses the language of the browser", () => {
  assert.equal(start(null, ["es-MX", "en"]).lang, "es");
  assert.equal(start(null, ["ar-AE"]).lang, "ar");
  assert.equal(start(null, ["en-GB", "es"]).lang, "en");
  assert.equal(start(null, ["gu-IN", "es-ES"]).lang, "es", "the next language that the person reads");
  assert.equal(start(null, ["gu-IN"]).lang, "en", "a language that we do not have");
  assert.equal(start(null, []).lang, "en");
});

test("a choice stays for the next visit, and a wrong value does not count", () => {
  assert.equal(start("en", ["es-MX"]).lang, "en");
  assert.equal(start("ar", ["en"]).lang, "ar");
  assert.equal(start("xx", ["es"]).lang, "es");
  assert.equal(start(null, ["es"], false).lang, "es", "a private window without storage");
});

test("Arabic goes from right to left", () => {
  assert.equal(start("ar", []).dir, "rtl");
  assert.equal(start("es", []).dir, "ltr");
  assert.equal(directionOf("ar"), "rtl");
  assert.equal(directionOf("es"), "ltr");
});

test("nobody sees the English page for a moment before another language", () => {
  assert.equal(start("es", []).style.visibility, "hidden");
  assert.equal(start("en", []).style.visibility, "");
});

test("the account wins, but English on an account that nobody changed does not", () => {
  assert.equal(accountLanguage("ar", { now: "en", chosen: false }), "ar");
  assert.equal(accountLanguage("en", { now: "es", chosen: false }), "es");
  assert.equal(accountLanguage("en", { now: "es", chosen: true }), "en");
  assert.equal(accountLanguage("fr", { now: "es", chosen: true }), "es", "a language that we do not have");
});

test("a text follows the language, also when a file read its part before", () => {
  const texts = translated(
    { a: { hello: "Hello", only: "Only English", many: (n: number) => `${n} homes`, list: [{ x: "One" }, { x: "Two" }] } },
    { es: { a: { hello: "Hola", many: (n: number) => `${n} casas`, list: [{ x: "Uno" }] } } },
  );
  const part = texts.a;
  assert.equal(part.hello, "Hello");
  speak("es");
  assert.equal(part.hello, "Hola");
  assert.equal(part.many(3), "3 casas");
  assert.equal(part.only, "Only English", "a text without a translation stays in English");
  assert.deepEqual(part.list.map(({ x }) => x), ["Uno", "Two"]);
  assert.deepEqual(Object.keys(part), ["hello", "only", "many", "list"]);
  assert.deepEqual({ ...part }.hello, "Hola");
  assert.equal(texts.a, part, "the same part is the same object");
  speak("ar");
  assert.equal(part.hello, "Hello", "a language without a file");
  speak("en");
  assert.equal(spoken(), "en");
});

/** Every text of a file with its address, for example "access.menu.team". */
function flat(part: unknown, path = ""): [string, unknown][] {
  if (part && typeof part === "object") return Object.entries(part).flatMap(([key, value]) => flat(value, path ? `${path}.${key}` : key));
  return [[path, part]];
}

// A missing text shows in English, so it does not stop the work of anybody. A wrong one would break a screen.
for (const [name, other] of Object.entries({ es, ar })) {
  test(`${name}.ts fits en.ts`, (t) => {
    speak("en");
    const there = new Map(flat(other));
    const missing = [];
    for (const [path, text] of flat(en)) {
      const found = there.get(path);
      if (found === undefined) { missing.push(path); continue; }
      assert.equal(typeof found, typeof text, path);
      if (typeof text === "function") assert.equal((found as () => void).length, text.length, `${path}: the values between the brackets`);
    }
    if (missing.length) t.diagnostic(`${name}.ts: ${missing.length} texts show in English: ${missing.slice(0, 20).join(", ")}`);
  });

  test(`messages/${name}.json fits en.json`, (t) => {
    const read = (file: string): Record<string, string> => JSON.parse(readFileSync(new URL(`../messages/${file}.json`, import.meta.url), "utf8"));
    const english = read("en"), found = read(name);
    const values = (text: string) => [...new Set(text.match(/\{\w+\}/g) ?? [])].sort().join();
    const missing = [];
    for (const [key, text] of Object.entries(english)) {
      if (found[key] === undefined) { missing.push(key); continue; }
      assert.equal(values(found[key]), values(text), `${key}: the names between { and }`);
    }
    if (missing.length) t.diagnostic(`${name}.json: ${missing.length} texts show in English: ${missing.slice(0, 20).join(", ")}`);
  });
}
