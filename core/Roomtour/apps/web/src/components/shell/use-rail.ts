"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type FocusEvent, type PointerEvent, type RefObject } from "react";
import { readDuration } from "@/lib/motion";

// Long enough that a mouse on its way to the page does not open the menu, or lose it at the edge.
const OPEN_AFTER = 100;
const CLOSE_AFTER = 200;

/** The width of the open menu in pixels. The token is in rem. */
const openWidth = () => {
  const root = getComputedStyle(document.documentElement);
  return parseFloat(root.getPropertyValue("--spacing-sidebar")) * parseFloat(root.fontSize);
};

type Page = RefObject<HTMLElement | null>;

const isGliding = (page: Page) => !!page.current?.getAnimations().length;

/** True if the open menu would lie on something. An empty page, or one that still loads, has nothing to cover. */
function isCovered(page: Page) {
  const width = openWidth();
  return [...(page.current?.querySelectorAll("h1, h2, p, a, button, input, img, canvas, table, .panel, [data-slot=skeleton]") ?? [])].some((part) => {
    const box = part.getBoundingClientRect();
    return box.width > 0 && box.left < width;
  });
}

/**
 * The menu at the left. `zone` goes on each part of it: the mouse or the keyboard on one of them opens it.
 * `over`: the open menu has enough free space, so the page keeps its place.
 */
export type Rail = { open: boolean; over: boolean; onToggle: () => void; zone: Record<string, unknown> };

/** A closed menu that opens while the mouse is on it. It moves the page only if it would cover something. A touch screen has a button for it. */
export function useRail(page: Page, pathname: string): Rail {
  const [open, setOpenState] = useState(false);
  const [over, setOver] = useState(true);
  // A link in the open menu leads to another page: look at that one from the start.
  const [lookedAt, setLookedAt] = useState(pathname);
  if (lookedAt !== pathname) {
    setLookedAt(pathname);
    setOver(true);
  }
  const isOpen = useRef(false);
  const setOpen = useCallback(
    (next: boolean) => {
      if (next === isOpen.current) return;
      isOpen.current = next;
      // On a wide screen the page has a margin at each side. The menu can be there.
      // While the page still glides, its parts are not in their place: keep the last answer.
      if (next && !isGliding(page)) setOver(!isCovered(page));
      setOpenState(next);
    },
    [page]
  );
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const hovered = useRef(false);

  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => {
    if (!open) return;
    const away = (event: Event) => !(event.target as Element).closest?.("[data-rail]") && setOpen(false);
    const escape = (event: KeyboardEvent) => event.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", escape);
    };
  }, [open, setOpen]);

  // The content can come after the menu opened, and the window can change.
  useEffect(() => {
    const element = page.current;
    if (!open || !over || !element) return;
    let frame = 0;
    const look = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => isCovered(page) && setOver(false));
    };
    look();
    const content = new MutationObserver(look);
    content.observe(element, { childList: true, subtree: true });
    window.addEventListener("resize", look);
    return () => {
      cancelAnimationFrame(frame);
      content.disconnect();
      window.removeEventListener("resize", look);
    };
  }, [open, over, page, pathname]);

  function later(next: boolean) {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setOpen(next), next ? OPEN_AFTER : CLOSE_AFTER);
  }
  function hover(event: PointerEvent, inside: boolean) {
    if (event.pointerType !== "mouse") return;
    hovered.current = inside;
    later(inside);
  }

  return {
    open,
    over,
    onToggle: () => setOpen(!open),
    zone: {
      "data-rail": true,
      onPointerEnter: (event: PointerEvent) => hover(event, true),
      onPointerLeave: (event: PointerEvent) => hover(event, false),
      onFocus: (event: FocusEvent) => event.target.matches(":focus-visible") && later(true),
      onBlur: () => !hovered.current && later(false),
    },
  };
}

/**
 * Lets the page follow the menu. Its width changes once, and then it glides from the old left edge
 * to the new one with its right edge in place. A change of the width on every frame would draw the
 * page, and a 3D home, again each time.
 */
export function useFollowRail(page: Page, open: boolean, over: boolean) {
  const last = useRef<{ from: number; to: number; glide?: Animation }>(undefined);

  useLayoutEffect(() => {
    const element = page.current;
    if (!element) return;
    const to = element.offsetLeft;
    // The mouse can turn back halfway: start from where the page is now.
    const done = last.current?.glide?.effect?.getComputedTiming().progress ?? 1;
    const from = last.current ? last.current.from + (last.current.to - last.current.from) * done : to;
    last.current?.glide?.cancel();
    const width = element.offsetWidth;
    const still = from === to || !to || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const glide = still
      ? undefined
      : element.animate([{ transform: `scaleX(${(width + to - from) / width})` }, { transform: "none" }], {
          duration: readDuration("--duration-slow"),
          easing: getComputedStyle(element).getPropertyValue("--ease-emphasized").trim() || "ease-out",
        });
    last.current = { from, to, glide };
  }, [open, over, page]);
}
