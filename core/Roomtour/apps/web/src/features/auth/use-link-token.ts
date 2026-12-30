"use client";

import { useSyncExternalStore } from "react";

function onHashChange(changed: () => void) {
  window.addEventListener("hashchange", changed);
  return () => window.removeEventListener("hashchange", changed);
}

const readToken = () => new URLSearchParams(window.location.hash.slice(1)).get("token") ?? "";

/** The secret of a link, after "#". null on the server, which never sees that part. */
export const useLinkToken = () => useSyncExternalStore(onHashChange, readToken, () => null);
