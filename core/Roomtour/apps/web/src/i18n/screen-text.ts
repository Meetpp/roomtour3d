import arMessages from "../messages/ar.json" with { type: "json" };
import messages from "../messages/en.json" with { type: "json" };
import esMessages from "../messages/es.json" with { type: "json" };
import arScreens from "../messages/screens.ar.json" with { type: "json" };
import esScreens from "../messages/screens.es.json" with { type: "json" };
import { ar } from "./ar.ts";
import { texts as english } from "./en.ts";
import { es } from "./es.ts";
import { spoken, type Language } from "./language.ts";

type Texts = Record<string, string>;
/**
 * `texts`: English text → the same text in one language. `#` is a number or a time, `{0}` is any text.
 * `rooms`: the names on a plan. A plan can print them in capital letters.
 */
type Screens = { texts: Texts; rooms: Texts };
type Source = { screens: Screens; files: [object, object][]; to: string; comma: string; clock: [string, string] };
/** `places`: the places of the English text in their order, such as ["{0}", "#", "#"]. */
type Pattern = { form: RegExp; places: string[]; to: string };
type Book = {
  exact: Map<string, string>;
  rooms: Map<string, string>;
  patterns: Pattern[];
  months: Map<string, string>;
  roomPatterns: Pattern[];
  to: string;
  comma: string;
  clock: [string, string];
  known: Map<string, string>;
};

/** A function, because en.ts also needs this file: at the start its texts are not there yet. */
function sourceOf(language: Language): Source | undefined {
  if (language === "es")
    return { screens: esScreens, files: [[english, es], [messages, esMessages]], to: "a", comma: ", ", clock: ["AM", "PM"] };
  if (language === "ar")
    return { screens: arScreens, files: [[english, ar], [messages, arMessages]], to: "إلى", comma: "، ", clock: ["ص", "م"] };
}

const LONGEST = 400;
const NUMBER = "(\\d[\\d.,:]*(?: ?[AP]M)?)";
const PLACE = /#|\{\d\}/;
/** "N" can be north, but also the first letter of a name. A screen that means north reads it from its file. */
const INITIALS = /^[A-Z]{1,2}$/;
const MONTHS = "Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sept?(?:ember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?";
const MONTH = new RegExp(`^(?:${MONTHS})$`);
const DAY_MONTH = new RegExp(`\\b(\\d{1,2}) (${MONTHS})\\b`, "g");
const MONTH_DAY = new RegExp(`\\b(${MONTHS}) (\\d{1,2}), (\\d{4})\\b`, "g");
const HOURS = /(\d{1,2}:\d{2} [AP]M) to (?=\d{1,2}:\d{2} [AP]M)/g;
const CLOCK = /(\d{1,2}:\d{2}) ?([AP])M\b/gi;

/** The same letters for texts that look the same: one kind of space and one kind of apostrophe. */
const plain = (text: string) => text.replace(/\s+/g, " ").replaceAll("’", "'");

function toPattern(english: string, to: string, flags = ""): Pattern {
  const parts = english.split(/(#|\{\d\})/).map((part) => {
    if (part === "#") return NUMBER;
    if (PLACE.test(part)) return "(.+?)";
    return part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  });
  return { form: new RegExp(`^${parts.join("")}$`, flags), places: english.match(/#|\{\d\}/g) ?? [], to };
}

/**
 * The texts of the language files. A screen can read one of them only one time, when its file loads
 * and the page is still in English. A text with two different translations is not safe, so it stays out.
 */
function addFiles(files: Source["files"], book: Map<string, string>) {
  const twice = new Set<string>();
  const add = (from: unknown, other: unknown) => {
    if (typeof from === "string" && typeof other === "string") {
      const text = plain(from);
      if (/\{\w+\}/.test(text) || INITIALS.test(text) || twice.has(text)) return;
      const before = book.get(text);
      if (before !== undefined && before !== other) {
        twice.add(text);
        book.delete(text);
      } else book.set(text, other);
    } else if (from && other && typeof from === "object" && typeof other === "object") {
      for (const [key, part] of Object.entries(from)) add(part, (other as Record<string, unknown>)[key]);
    }
  };
  files.forEach(([from, other]) => add(from, other));
}

function toMonths(language: string): Map<string, string> {
  const months = new Map<string, string>();
  for (let month = 0; month < 12; month++)
    for (const style of ["short", "long"] as const) {
      const name = (code: string) => new Date(Date.UTC(2000, month, 1)).toLocaleDateString(code, { month: style, timeZone: "UTC" });
      months.set(name("en"), name(language).replace(".", ""));
    }
  months.set("Sept", months.get("Sep")!);
  return months;
}

function toBook({ screens: { texts, rooms }, files, to, comma, clock }: Source, language: string): Book {
  const exact = new Map<string, string>();
  addFiles(files, exact);
  // The list for the screens has the last word.
  for (const [english, other] of Object.entries(texts)) if (!PLACE.test(english)) exact.set(english, other);
  return {
    exact,
    rooms: new Map(Object.entries(rooms).map(([english, other]) => [english.toLowerCase(), other])),
    patterns: Object.entries(texts).filter(([english]) => PLACE.test(english)).map(([english, other]) => toPattern(english, other)),
    roomPatterns: Object.entries(rooms).filter(([english]) => PLACE.test(english)).map(([english, other]) => toPattern(english, other, "i")),
    months: toMonths(language),
    to,
    comma,
    clock,
    known: new Map(),
  };
}

function find(text: string, book: Book): string | undefined {
  const exact = book.exact.get(text) ?? book.rooms.get(text.toLowerCase());
  if (exact !== undefined) return exact;
  const patterned = fill(text, book.patterns, book) ?? fill(text, book.roomPatterns, book);
  if (patterned !== undefined || !text.includes(", ")) return patterned;
  // A list of rooms. One word that is not a room, and it can be an address or a name.
  const rooms = text.split(", ").map((room) => book.rooms.get(room.toLowerCase()) ?? fill(room, book.roomPatterns, book));
  return rooms.includes(undefined) ? undefined : rooms.join(book.comma);
}

function fill(text: string, patterns: Pattern[], book: Book): string | undefined {
  for (const { form, places, to } of patterns) {
    const found = form.exec(text)?.slice(1);
    if (!found) continue;
    // The numbers come in their order. A name can stand in a different place of the sentence.
    const numbers = found.filter((_, at) => places[at] === "#");
    return to.replace(/#|\{\d\}/g, (place) => {
      if (place === "#") return numbers.shift() ?? place;
      const name = found[places.indexOf(place)] ?? place;
      return find(name, book) ?? name;
    });
  }
  return undefined;
}

/** Dates and times that a screen writes in English. Next to other English words, a date belongs to a person. */
function changeDates(text: string, { months, to, clock }: Book): string {
  if (MONTH.test(text)) return months.get(text) ?? text;
  if (!/\d/.test(text)) return text;
  const rest = text.replace(HOURS, "").replace(MONTH_DAY, "").replace(DAY_MONTH, "").replace(CLOCK, "");
  if (/[a-z]{2,}/i.test(rest)) return text;
  return text
    .replace(HOURS, `$1 ${to} `)
    .replace(MONTH_DAY, (_, month: string, day: string, year: string) => `${day} ${months.get(month) ?? month} ${year}`)
    .replace(DAY_MONTH, (_, day: string, month: string) => `${day} ${months.get(month) ?? month}`)
    .replace(CLOCK, (all, time: string, half: string) => (clock[0] === "AM" ? all : `${time} ${clock[/a/i.test(half) ? 0 : 1]}`));
}

const books: Partial<Record<Language, Book>> = {};

/**
 * The text of a screen in the language of the person (F16). It is for the texts that are written
 * directly in a screen, and for the messages of the server. A text that we do not know stays the same.
 */
export function screenText(text: string): string {
  const language = spoken();
  if (language === "en" || text.length > LONGEST || !/[a-z]/i.test(text)) return text;
  const source = books[language] ? undefined : sourceOf(language);
  if (source) books[language] = toBook(source, language);
  const book = books[language];
  if (!book) return text;
  const known = book.known.get(text);
  if (known !== undefined) return known;

  const [, before, middle, after] = /^(\s*)([\s\S]*?)(\s*)$/.exec(text)!;
  const answer = before + (find(plain(middle), book) ?? changeDates(middle, book)) + after;
  if (book.known.size > 5000) book.known.clear();
  book.known.set(text, answer);
  return answer;
}

const ARABIC = /[\u0600-\u06FF]/;
/** 12'2" × 11'6", 24 °C, £685,000 and +91 98765 43210. */
const KEPT = /\d+'(?:-?\d+(?:\.\d+)?")?(?: ?[×x] ?\d+'(?:-?\d+(?:\.\d+)?")?)*|-?\d+(?:\.\d+)? ?°[CF]?|[$£€¥₹] ?\d[\d,.]*\d|\+\d[\d ()-]{5,}\d/g;
const ADDRESS = /^\d+\S* [A-Za-z]/;

/**
 * In a line from right to left, the browser turns the parts of a size, a temperature, a phone number
 * and an address around: 12'2" becomes "2'12. Two marks that nobody sees keep such a part together.
 */
export function inOrder(text: string): string {
  if (spoken() !== "ar" || !/\d/.test(text) || text.includes("\u2066")) return text;
  const middle = text.trim();
  if (ADDRESS.test(middle) && !ARABIC.test(middle)) return text.replace(middle, () => `\u2066${middle}\u2069`);
  return text.replace(KEPT, "\u2066$&\u2069");
}

let countries: Map<string, string> | undefined;
let countriesIn: Language | undefined;

/** A country in the language of the person. Only for a list of countries: Jordan is also a first name. */
export function countryText(text: string): string {
  const language = spoken();
  if (language === "en") return text;
  if (countriesIn !== language) {
    const [from, other] = ["en", language].map((code) => new Intl.DisplayNames([code], { type: "region" }));
    const letters = [..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"];
    const codes = letters.flatMap((first) => letters.map((second) => first + second));
    countries = new Map(codes.map((code) => [from.of(code) ?? code, other.of(code) ?? code]));
    countriesIn = language;
  }
  return countries?.get(text) ?? text;
}

/**
 * A screen can hold its tab title in English: it writes it back after each change (front-door.tsx).
 * Two writers that never stop freeze the page. This says when to leave the title alone: after five
 * changes of the same title in one second.
 */
export function titleGuard() {
  let text = "";
  let from = 0;
  let times = 0;
  return (title: string, now: number): boolean => {
    if (title !== text || now - from > 1000) {
      text = title;
      from = now;
      times = 0;
    }
    times += 1;
    return times > 5;
  };
}
