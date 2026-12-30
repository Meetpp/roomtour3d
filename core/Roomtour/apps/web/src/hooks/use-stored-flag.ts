"use client";

import { useCallback, useSyncExternalStore } from "react";

// The "storage" event comes only from other tabs. This one tells the hooks in this tab.
const CHANGED = "stored-flag-change";

function subscribe(onChange: () => void) {
  window.addEventListener("storage", onChange);
  window.addEventListener(CHANGED, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(CHANGED, onChange);
  };
}

function read(key: string): boolean | null {
  try {
    const value = window.localStorage.getItem(key);
    return value === null ? null : value === "1";
  } catch {
    // Storage can be off, for example in a private window of some browsers.
    return null;
  }
}

/**
 * A yes or no that stays in localStorage, so it is the same after a reload and in every tab.
 * The server does not know it, so the first paint uses `fallback`.
 */
export function useStoredFlag(key: string, fallback = false) {
  const value = useSyncExternalStore(
    subscribe,
    () => read(key) ?? fallback,
    () => fallback
  );

  const set = useCallback(
    (next: boolean | ((old: boolean) => boolean)) => {
      const old = read(key) ?? fallback;
      const result = typeof next === "function" ? next(old) : next;
      try {
        window.localStorage.setItem(key, result ? "1" : "0");
      } catch {
        // Storage is off: the flag cannot be kept, so it stays as it is.
      }
      window.dispatchEvent(new Event(CHANGED));
    },
    [key, fallback]
  );

  return [value, set] as const;
}
