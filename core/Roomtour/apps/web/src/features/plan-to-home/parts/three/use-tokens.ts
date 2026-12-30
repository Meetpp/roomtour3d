"use client";

import { useEffect, useState } from "react";
import { useTheme } from "next-themes";

/**
 * A 3D material cannot take a Tailwind class, so the scene reads the same
 * tokens the rest of the app uses straight off the document and hands them
 * to Three.js as plain colours. Nothing here is a hand-picked colour: change
 * a token in globals.css and the 3D home changes with it.
 *
 * DESIGN.md rule 1 bans a raw colour in a component. This is how a canvas
 * obeys it.
 */

const TOKENS = [
  "--background",
  "--surface-1",
  "--surface-2",
  "--surface-3",
  "--foreground",
  "--muted-foreground",
  "--accent",
  "--accent-3",
  "--destructive",
  "--border",
  "--mat-wall",
  "--mat-wall-shaded",
  "--mat-floor-warm",
  "--mat-floor-cool",
  "--mat-floor-soft",
  "--mat-glass",
  "--mat-sky",
  "--mat-bounce",
  "--mat-key",
] as const;

export type TokenName = (typeof TOKENS)[number];
export type Tokens = Record<TokenName, string>;

/**
 * Turns any CSS colour the browser understands into a hex string Three.js can
 * parse. We paint one pixel and read it back, rather than trusting what
 * fillStyle gives us: a browser serialises a modern colour as `lab(...)` or
 * `oklch(...)`, not as hex, and Three.js cannot parse either. Painting makes
 * the browser do the conversion for us, whatever colour space the token uses.
 */
function toHex(value: string, fallback: string): string {
  if (!value) return fallback;
  try {
    const canvas = document.createElement("canvas");
    canvas.width = 1;
    canvas.height = 1;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) return fallback;

    context.clearRect(0, 0, 1, 1);
    context.fillStyle = value;
    // An unparseable colour leaves fillStyle untouched, so the pixel stays
    // clear and we can tell the difference from a real black.
    context.fillRect(0, 0, 1, 1);

    const [r, g, b, a] = context.getImageData(0, 0, 1, 1).data;
    if (a === 0) return fallback;

    const hex = (n: number) => n.toString(16).padStart(2, "0");
    return `#${hex(r)}${hex(g)}${hex(b)}`;
  } catch {
    return fallback;
  }
}

/** Only used if the document has no tokens, which should not happen. */
const FALLBACK: Tokens = {
  "--background": "#000000",
  "--surface-1": "#1f1f22",
  "--surface-2": "#272729",
  "--surface-3": "#323235",
  "--foreground": "#ededed",
  "--muted-foreground": "#a1a1a6",
  "--accent": "#939f6a",
  "--accent-3": "#6fa8f5",
  "--destructive": "#e5484d",
  "--border": "#39393c",
  "--mat-wall": "#e8e2d8",
  "--mat-wall-shaded": "#d2cbc0",
  "--mat-floor-warm": "#b58a5c",
  "--mat-floor-cool": "#c6ccd2",
  "--mat-floor-soft": "#c2a593",
  "--mat-glass": "#b8d8e6",
  "--mat-sky": "#e6eef6",
  "--mat-bounce": "#9c7f5e",
  "--mat-key": "#fdf8ef",
};

function read(): Tokens {
  const style = getComputedStyle(document.documentElement);
  const out = {} as Tokens;
  for (const token of TOKENS) {
    out[token] = toHex(style.getPropertyValue(token).trim(), FALLBACK[token]);
  }
  return out;
}

export function useTokens(): Tokens {
  const { resolvedTheme } = useTheme();
  const [tokens, setTokens] = useState<Tokens>(() => (typeof document === "undefined" ? FALLBACK : read()));

  useEffect(() => {
    // The class that carries the theme is set on <html> by next-themes, and
    // it lands after the first paint, so read on the next frame.
    const id = requestAnimationFrame(() => setTokens((old) => {
      const now = read();
      // The same colours keep the same object, so a scene is not built again for nothing.
      return TOKENS.every((token) => old[token] === now[token]) ? old : now;
    }));
    return () => cancelAnimationFrame(id);
  }, [resolvedTheme]);

  return tokens;
}

/** True when the person has asked their system for less motion. */
export function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);

  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReduced(query.matches);
    const onChange = (event: MediaQueryListEvent) => setReduced(event.matches);
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, []);

  return reduced;
}
