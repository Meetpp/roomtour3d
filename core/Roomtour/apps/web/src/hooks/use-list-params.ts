"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { PageQuery } from "@/api";

/** Rows on a page. A grid of cards uses GRID_SIZES, so every row of 2 or 3 cards is full. */
export const PAGE_SIZES = [10, 20, 50];
export const GRID_SIZES = [12, 24, 48];

/**
 * The page, the page size, the search and the status of a list, kept in the address:
 * `?page=2&size=20&q=priya&status=hold`. A reload, the back button and a shared link
 * show the same page. The component that uses it must be inside <Suspense>.
 */
export function useListParams(defaults: { sizes?: number[]; status?: string } = {}) {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const sizes = defaults.sizes ?? PAGE_SIZES;
  const fallbackSize = sizes[1] ?? sizes[0];

  const page = Math.max(1, Math.floor(Number(params.get("page")) || 1));
  const sizeAsked = Number(params.get("size"));
  const size = sizes.includes(sizeAsked) ? sizeAsked : fallbackSize;
  const q = params.get("q") ?? "";
  const status = params.get("status") ?? defaults.status ?? "";

  /** Change some values. A new search, status or size starts again at page 1. */
  const set = useCallback(
    (change: Partial<{ page: number; size: number; q: string; status: string; role: string }>) => {
      const next = new URLSearchParams(params.toString());
      // Another list: the lead that was open (F20) closes.
      next.delete("lead");
      // Any change but the page starts again at page 1.
      const resets = Object.keys(change).some((key) => key !== "page");
      const values = { ...change, page: change.page ?? (resets ? 1 : page) };
      for (const [key, value] of Object.entries(values)) {
        const empty =
          value === "" ||
          value === undefined ||
          (key === "page" && value === 1) ||
          (key === "size" && value === fallbackSize) ||
          (key === "status" && value === (defaults.status ?? ""));
        if (empty) next.delete(key);
        else next.set(key, String(value));
      }
      const query = next.toString();
      // replace: typing a search must not fill the history with one entry for each letter.
      router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
    },
    [params, page, fallbackSize, defaults.status, pathname, router]
  );

  /** The address of another page, for a real link. */
  const hrefOf = useCallback(
    (target: number) => {
      const next = new URLSearchParams(params.toString());
      next.delete("lead");
      if (target <= 1) next.delete("page");
      else next.set("page", String(target));
      const query = next.toString();
      return query ? `${pathname}?${query}` : pathname;
    },
    [params, pathname]
  );

  const query: PageQuery = useMemo(() => ({ page, size, q, status }), [page, size, q, status]);
  const toPage = useCallback((target: number) => set({ page: target }), [set]);
  return { page, size, sizes, q, status, query, set, hrefOf, toPage, params };
}

const SEARCH_WAIT_MS = 300;

/**
 * The text of a search box. It shows each letter at once, and writes `q` in the address
 * 300 ms after the last letter, so the server is asked once and not for each letter.
 */
export function useSearchBox(list: { q: string; set: (change: { q: string }) => void }) {
  const [text, setText] = useState(list.q);
  const sent = useRef(list.q);
  const set = useRef(list.set);
  useEffect(() => {
    set.current = list.set;
  });

  // The address changed without the box: the back button, or "Clear".
  useEffect(() => {
    if (list.q !== sent.current) {
      sent.current = list.q;
      setText(list.q);
    }
  }, [list.q]);

  useEffect(() => {
    if (text.trim() === sent.current.trim()) return;
    const timer = window.setTimeout(() => {
      sent.current = text.trim();
      set.current({ q: text.trim() });
    }, SEARCH_WAIT_MS);
    return () => window.clearTimeout(timer);
  }, [text]);

  return [text, setText] as const;
}
