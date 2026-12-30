// The language of the screens (F16). The texts are in en.ts and in messages/en.json, and each
// language has the same files with its own name. A text with no translation shows in English.

export const LANGUAGES = { en: "English", es: "Español", ar: "العربية" } as const;
export type Language = keyof typeof LANGUAGES;

const CODES = Object.keys(LANGUAGES) as Language[];
/** The language that a person selected in this browser. Empty: nobody did, so the browser decides. */
const KEY = "twinnest-language";

const isLanguage = (code: string): code is Language => (CODES as string[]).includes(code);
export const directionOf = (language: Language) => (language === "ar" ? "rtl" : "ltr");

/**
 * Runs before the first drawing of a page (app/layout.tsx). It selects the language: the choice of
 * the person, then the first language of the browser that we have, then English. The page comes
 * from the server in English, so for a different language it waits for <LanguageGate>.
 * It is a text, because a page runs it before any of our files.
 */
export const START_SCRIPT = `(function (codes) {
  var root = document.documentElement, saved = null;
  try { saved = localStorage.getItem("${KEY}"); } catch (e) {}
  var wanted = [saved].concat(navigator.languages || []).map(function (l) { return String(l).slice(0, 2).toLowerCase(); });
  var language = wanted.filter(function (l) { return codes.indexOf(l) >= 0; })[0] || "en";
  root.lang = language;
  root.dir = language === "ar" ? "rtl" : "ltr";
  if (language === "en") return;
  root.style.visibility = "hidden";
  setTimeout(function () { root.style.visibility = ""; }, 4000);
})(${JSON.stringify(CODES)});`;

/** The language that the start script selected. On the server it is English. */
function atStart(): Language {
  const code = typeof document === "undefined" ? "en" : document.documentElement.lang;
  return isLanguage(code) ? code : "en";
}

let now = atStart();
let onScreen = now;
const listeners = new Set<() => void>();

/** The language that the texts use at this moment. */
export const spoken = () => onScreen;

/** Only <LanguageGate> and the tests use this. */
export function speak(language: Language) {
  onScreen = language;
}

export const language = () => now;

export function onLanguage(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function chosen(): boolean {
  try {
    return localStorage.getItem(KEY) !== null;
  } catch {
    return false;
  }
}

/** The language after the settings of an account arrive. */
export function accountLanguage(saved: string, here = { now, chosen: chosen() }): Language {
  if (!isLanguage(saved)) return here.now;
  // Each new account has English. It is a choice only if the person selected a language here.
  return saved === "en" && !here.chosen ? here.now : saved;
}

/** Shows the app in this language, now and at the next visit. */
export function changeLanguage(code: string) {
  if (!isLanguage(code)) return;
  let kept = false;
  try {
    localStorage.setItem(KEY, code);
    kept = localStorage.getItem(KEY) === code;
  } catch {}
  if (code === now) return;
  // Some files read a text only one time, when they load. A new page load reads all of them again.
  if (kept) return window.location.reload();
  now = code;
  document.documentElement.lang = code;
  document.documentElement.dir = directionOf(code);
  listeners.forEach((listener) => listener());
}
