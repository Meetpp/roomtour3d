"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, type Page, type PageQuery } from "@/api";

/**
 * Loads one page of a list for the query in the address. Keeps the last page on the screen
 * while the next one loads, so the list does not jump. If the page is past the end (the last
 * row of the last page was deleted), it asks `toPage` to go to the last page that exists.
 */
export function usePaged<T>(
  read: (query: PageQuery) => Promise<Page<T>>,
  query: PageQuery,
  toPage: (page: number) => void,
  enabled = true
) {
  const router = useRouter();
  const [data, setData] = useState<Page<T> | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(false);
  // Refs: a new function on each render must not load the page again.
  const latest = useRef({ read, toPage });
  useEffect(() => {
    latest.current = { read, toPage };
  });
  const key = JSON.stringify(query);

  const reload = useCallback(async () => {
    const asked = JSON.parse(key) as PageQuery;
    setLoading(true);
    try {
      const page = await latest.current.read(asked);
      setError(null);
      const last = Math.max(1, Math.ceil(page.total / page.size));
      if (page.items.length === 0 && asked.page > last) latest.current.toPage(last);
      else setData(page);
    } catch (cause) {
      // The sign-in ended: the same as useLoad in features/F19/parts.tsx.
      if (cause instanceof ApiError && cause.status === 401) router.replace("/login");
      else setError(cause);
    } finally {
      setLoading(false);
    }
  }, [key, router]);

  useEffect(() => {
    if (enabled) reload();
  }, [enabled, reload]);

  return { data, setData, error, loading, reload };
}
