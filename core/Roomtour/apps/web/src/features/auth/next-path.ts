/** Pages of a visitor. Nobody returns to one of these after the sign-in. */
const VISITOR_PAGES = ["/login", "/signup", "/invite", "/forgot-password", "/reset-password", "/confirm-email"];

/** A made-up origin: an address that leaves it is not a page of our site. */
const HERE = "https://here.invalid";

/**
 * The page to open after the sign-in, or null. Anybody can write ?next= in a link, so only a
 * page of our own site passes: "//evil.example" and "/\evil.example" are other sites.
 */
export function safeNext(value: string | null): string | null {
  if (!value?.startsWith("/")) return null;
  let url: URL;
  try {
    url = new URL(value, HERE);
  } catch {
    return null;
  }
  // "/.//evil.example" stays on our origin here, but its path is an address of another site.
  if (url.origin !== HERE || url.pathname.startsWith("//")) return null;
  if (VISITOR_PAGES.includes(url.pathname)) return null;
  return url.pathname + url.search + url.hash;
}

/** The sign-in page, with the page to come back to. `ended`: this person was signed in before. */
export function loginPath(from: string, ended: boolean): string {
  const query = new URLSearchParams();
  const next = safeNext(from);
  if (next && next !== "/") query.set("next", next);
  if (ended) query.set("ended", "1");
  return query.size ? `/login?${query}` : "/login";
}
