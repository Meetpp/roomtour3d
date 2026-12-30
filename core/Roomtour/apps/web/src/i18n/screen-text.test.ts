import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { afterEach, test } from "node:test";
import { speak } from "./language.ts";
import { en } from "./en.ts";
import { countryText, inOrder, screenText, titleGuard } from "./screen-text.ts";

const read = (code: string) =>
  JSON.parse(readFileSync(new URL(`../messages/screens.${code}.json`, import.meta.url), "utf8")) as Record<
    "texts" | "rooms",
    Record<string, string>
  >;

afterEach(() => speak("en"));

test("in English every text stays as it is", () => {
  for (const text of ["Save changes", "Kitchen", "3 m", "Floor 2"]) assert.equal(screenText(text), text);
});

test("a text of a screen comes in the language of the person", () => {
  speak("es");
  assert.equal(screenText("Save changes"), "Guardar cambios");
  speak("ar");
  assert.equal(screenText("Save changes"), "حفظ التغييرات");
});

test("the spaces around a text stay, because it can be a part of a sentence", () => {
  speak("es");
  assert.equal(screenText(" rooms, "), " habitaciones, ");
});

test("both kinds of apostrophe find the same text", () => {
  speak("es");
  assert.equal(screenText("Before It’s Built."), "Antes de construirse.");
  assert.equal(screenText("Before It's Built."), "Antes de construirse.");
});

test("a number or a name goes into its place", () => {
  speak("es");
  assert.equal(screenText("Floor 12"), "Planta 12");
  assert.equal(screenText("4.20 × 3.10 m"), "4.20 × 3.10 m");
  assert.equal(screenText("Unit A-501 already has a booking record."), "La unidad A-501 ya tiene un registro de reserva.");
  speak("ar");
  assert.equal(screenText("4.20 × 3.10 m"), "4.20 × 3.10 م");
});

test("a name that is only a number goes into the place of the name", () => {
  speak("es");
  assert.equal(screenText("Unit 501 already has a booking record."), "La unidad 501 ya tiene un registro de reserva.");
  assert.equal(screenText("7, page 2 of your file"), "7, página 2 de tu archivo");
});

test("a text in the place of a name is also translated", () => {
  speak("es");
  assert.equal(screenText("Settings - Room Tour 3D"), "Ajustes - Room Tour 3D");
});

test("times of the sun, one or more", () => {
  speak("es");
  assert.equal(screenText("7:05 AM to 9:30 AM"), "7:05 AM a 9:30 AM");
  assert.equal(screenText("7:05 AM to 9:30 AM, 1:00 PM to 5:00 PM"), "7:05 AM a 9:30 AM, 1:00 PM a 5:00 PM");
});

test("a date and a time inside a text that is already translated", () => {
  speak("es");
  assert.equal(screenText("26 December 2026"), "26 diciembre 2026");
  assert.equal(screenText("25 Dec, 9:29 pm"), "25 dic, 9:29 pm");
  assert.equal(screenText("Dec 26, 2026"), "26 dic 2026");
  assert.equal(screenText("January"), "enero");
  speak("ar");
  assert.equal(screenText("شمس معظم النهار, 7:10 AM to 6:05 PM"), "شمس معظم النهار, 7:10 ص إلى 6:05 م");
  assert.equal(screenText("10:00 AM"), "10:00 ص");
});

test("a date or a unit that a screen puts into a sentence", () => {
  speak("es");
  assert.match(en.policy.version("1.0", "26 December 2026"), /26 diciembre 2026/);
  assert.match(en.architectHome.updated("25 Dec, 9:29 pm"), /25 dic/);
  assert.match(en.access.whatsappText("Palm Grove", "https://example.com/s/A-1"), /Palm Grove.*https:\/\/example.com\/s\/A-1/);
  speak("en");
  assert.equal(en.policy.version("1.0", "26 December 2026"), "Version 1.0, 26 December 2026");
});

test("a date in the words of a person stays", () => {
  speak("es");
  assert.equal(screenText("Please call me on 5 May"), "Please call me on 5 May");
});

test("a text of the language files that a screen read one time in English", () => {
  speak("es");
  assert.equal(screenText("New businesses"), "Empresas nuevas");
  assert.equal(screenText("Main bedroom"), "Dormitorio principal");
});

test("an English text with two meanings in the language files stays English", () => {
  speak("es");
  const two = "Open"; // "Abrir" the action and "Abierto" the window
  assert.equal(screenText(two), two);
});

test("country names, only where a list of countries is", () => {
  speak("es");
  assert.equal(countryText("Germany"), "Alemania");
  assert.equal(countryText("Not a country"), "Not a country");
  assert.equal(screenText("Jordan"), "Jordan");
  speak("en");
  assert.equal(countryText("Germany"), "Germany");
});

test("a room name of a plan can have capital letters", () => {
  speak("es");
  assert.equal(screenText("MASTER BEDROOM"), "Dormitorio principal");
  assert.equal(screenText("Bedroom 2"), "Dormitorio 2");
});

test("the words of a person stay as they are", () => {
  speak("es");
  for (const text of ["Palm Grove (sample)", "Welcome to Goa", "Alex", "alex@example.com", "Type B, 2 BHK large", "", "  "])
    assert.equal(screenText(text), text);
});

test("the same texts are in each language, with the same places for names and numbers", () => {
  const es = read("es");
  const ar = read("ar");
  const places = (text: string) => (text.match(/\{\d\}|#/g) ?? []).sort().join();
  for (const group of ["texts", "rooms"] as const) {
    assert.deepEqual(Object.keys(ar[group]), Object.keys(es[group]));
    for (const language of [es, ar])
      for (const [english, other] of Object.entries(language[group])) {
        assert.ok(other.trim(), `no translation: ${english}`);
        assert.equal(places(other), places(english), english);
      }
  }
});

test("a translated text does not change again", () => {
  for (const code of ["es", "ar"] as const) {
    speak(code);
    for (const group of Object.values(read(code)))
      for (const english of Object.keys(group)) {
        const once = screenText(english);
        assert.equal(screenText(once), once, english);
      }
  }
});

test("a room name with a number can stand in capital letters on the plan", () => {
  speak("es");
  assert.equal(screenText("BEDROOM 1"), screenText("Bedroom 1"));
  speak("ar");
  assert.equal(screenText("BEDROOM 1"), "غرفة نوم 1");
});

test("a list of room names, but not a list with a different word", () => {
  speak("es");
  assert.equal(screenText("KITCHEN, BEDROOM 1"), `${screenText("Kitchen")}, ${screenText("Bedroom 1")}`);
  assert.equal(screenText("Kitchen, London"), "Kitchen, London");
  speak("ar");
  assert.equal(screenText("KITCHEN, BEDROOM 1"), `${screenText("Kitchen")}، ${screenText("Bedroom 1")}`);
});

test("the initials of a person are not a direction", () => {
  speak("ar");
  for (const text of ["N", "S", "NE"]) assert.equal(screenText(text), text);
});

test("the clock of the first page", () => {
  speak("es");
  assert.equal(screenText("07:30 · Morning"), "07:30 · Mañana");
});

test("a size, a temperature, a phone number and an address keep their order in Arabic", () => {
  speak("ar");
  const kept = (text: string) => `\u2066${text}\u2069`;
  assert.equal(inOrder("12'2\" × 11'6\""), kept("12'2\" × 11'6\""));
  assert.equal(inOrder("10'"), kept("10'"));
  assert.equal(inOrder("الحرارة 24 °C"), `الحرارة ${kept("24 °C")}`);
  assert.equal(inOrder("عدد الغرف: 7 · £685,000"), `عدد الغرف: 7 · ${kept("£685,000")}`);
  assert.equal(inOrder("₹2.45 Cr"), `${kept("₹2.45")} Cr`);
  assert.equal(inOrder("+91 98765 43210"), kept("+91 98765 43210"));
  assert.equal(inOrder("8 Sample Street, London"), kept("8 Sample Street, London"));
  assert.equal(inOrder(" 8 Sample Street "), ` ${kept("8 Sample Street")} `);
});

test("the order is set one time only, and never for a code, an email or another language", () => {
  speak("ar");
  assert.equal(inOrder(inOrder("24 °C")), inOrder("24 °C"));
  for (const text of ["DEM-FGYA", "alex@example.com", "Type A, 2 BHK", "3", "7:05", "الطابق 3"]) assert.equal(inOrder(text), text);
  speak("es");
  assert.equal(inOrder("12'2\""), "12'2\"");
});

test("a tab title that another part writes back again and again stays in English", () => {
  const held = titleGuard();
  // Next.js writes a title twice or three times when a page opens. That is normal.
  assert.deepEqual([0, 5, 10].map((at) => held("Plans - Room Tour 3D", at)), [false, false, false]);
  assert.deepEqual([11, 12, 13].map((at) => held("Plans - Room Tour 3D", at)), [false, false, true]);
  assert.equal(held("Leads - Room Tour 3D", 14), false);
  assert.equal(held("Plans - Room Tour 3D", 2000), false);
});
