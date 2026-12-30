"use client";

import { useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";

export const FRAME_ID = "app-frame";

const never = () => () => {};

/**
 * Puts a background behind the whole frame, so the top bar and the menu blend into it. It is not a
 * part of the page there, so it keeps its place while the page glides beside the menu.
 * Give the child `fixed` and a negative z-index.
 */
export function BehindFrame({ children }: { children: ReactNode }) {
  const frame = useSyncExternalStore(never, () => document.getElementById(FRAME_ID), () => null);
  return frame && createPortal(children, frame);
}
