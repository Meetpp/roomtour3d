"use client";

/**
 * Choices of this person: language, currency and units. A signed-in person keeps them on the
 * account (GET and PUT /settings). This browser keeps a copy, so a page draws them at once and
 * a person who is not signed in still has them.
 */
import { useEffect, useSyncExternalStore } from "react";
import {
  ApiError,
  getAccountSettings,
  saveAccountSettings,
  wasSignedIn,
  type AccountSettings,
  type SettingOption,
} from "@/api";
import { accountLanguage, changeLanguage, language } from "@/i18n/language";

/** Used until the API answers, and when it cannot. The API sends the real list. */
export const CURRENCIES: [string, string][] = [
  ["USD", "US Dollar"],
  ["EUR", "Euro"],
  ["GBP", "British Pound"],
  ["INR", "Indian Rupee"],
  ["AED", "UAE Dirham"],
];

export type Settings = { language: string; currency: string; unit: "m" | "ft" };
export type SettingOptions = AccountSettings["options"];

/** An empty currency is automatic: that of the unit for a home, that of the country for a payment (F22). */
const initial: Settings = { language: "en", currency: "", unit: "m" };
const KEY = "twinnest-settings";

type State = {
  settings: Settings;
  options: SettingOptions | null;
  /** local: only this browser. account: loaded from the account. */
  source: "local" | "loading" | "account" | "failed";
  error: string;
};

let state: State | null = null;
let loaded = false;
const listeners = new Set<() => void>();
const serverState: State = { settings: initial, options: null, source: "local", error: "" };

function read(): State {
  if (state) return state;
  let settings = initial;
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    // An older copy can have a choice that is gone. The API refuses a field that it does not know.
    delete saved.temp;
    settings = { ...initial, ...saved };
  } catch {}
  // The language has its own place, because a page needs it before this file loads (F16).
  return (state = { settings: { ...settings, language: language() }, options: null, source: "local", error: "" });
}

function set(next: Partial<State>) {
  state = { ...read(), ...next };
  // Storage can be off in a private window. The choice then lasts until a reload.
  try {
    localStorage.setItem(KEY, JSON.stringify(state.settings));
  } catch {}
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

const fromAccount = (answer: AccountSettings): Settings => ({
  ...answer.values,
  language: accountLanguage(answer.values.language),
  currency: answer.values.currency ?? "",
});

const message = (cause: unknown) =>
  cause instanceof Error ? cause.message : "Something went wrong. Try again.";

/** Loads the choices of the account, once for each sign-in and page load. Again with force, after an error. */
export function loadSettings(force = false) {
  if (!wasSignedIn()) {
    // The next person who signs in here has their own choices.
    loaded = false;
    return;
  }
  if (loaded && !force) return;
  loaded = true;
  set({ source: "loading", error: "" });
  getAccountSettings().then(
    (answer) => {
      const settings = fromAccount(answer);
      set({ settings, options: answer.options, source: "account" });
      if (settings.language !== language()) changeLanguage(settings.language);
    },
    (cause) => {
      // 401: the session ended. The choices of this browser still work, and the next sign-in asks again.
      const ended = cause instanceof ApiError && cause.status === 401;
      if (ended) loaded = false;
      set(ended ? { source: "local" } : { source: "failed", error: message(cause) });
    },
  );
}

function useStore(): State {
  const current = useSyncExternalStore(subscribe, read, () => serverState);
  useEffect(() => loadSettings(), []);
  return current;
}

export function useSettings(): Settings {
  return useStore().settings;
}

/** Everything the Settings page needs: the choices, the lists and the state of the loading. */
export function useSettingsState(): State {
  return useStore();
}

/** The currencies a person can choose, as [code, name]. */
export function useCurrencies(): [string, string][] {
  const options = useStore().options;
  return options ? options.currencies.map(({ value, label }: SettingOption) => [value, label]) : CURRENCIES;
}

/**
 * Saves a choice here at once, then on the account. If the account refuses it, the old choice
 * comes back and the promise fails with a text for the person.
 */
export async function saveSettings(next: Partial<Settings>) {
  await save(next);
  // After the account has it, because this can load the page again.
  if (next.language) changeLanguage(next.language);
}

async function save(next: Partial<Settings>) {
  const before = read().settings;
  const settings = { ...before, ...next };
  set({ settings, error: "" });
  if (!wasSignedIn()) return;
  try {
    const answer = await saveAccountSettings({ ...settings, currency: settings.currency || null });
    set({ settings: fromAccount(answer), options: answer.options, source: "account" });
  } catch (cause) {
    if (cause instanceof ApiError && cause.status === 401) return;
    set({ settings: before });
    throw new Error(message(cause));
  }
}

export function formatArea(squareMetres: number, unit: Settings["unit"]) {
  return unit === "ft"
    ? `${Math.round(squareMetres * 10.764)} sq ft`
    : `${squareMetres.toFixed(1)} m²`;
}

export function formatPrice(amount: number, currency: string) {
  return `${currency} ${new Intl.NumberFormat("en").format(amount)}`;
}
