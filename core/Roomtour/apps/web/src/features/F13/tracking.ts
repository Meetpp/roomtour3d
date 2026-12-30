// The answer, the visitor and the visit, as this browser remembers them.
import type { SharedFrom, Visit } from "@/api";

type Consent = "yes" | "no";

const CONSENT = "visit-consent";
const VISITOR = "visitor-id";

// A browser can refuse storage, for example in private mode. Then the values live until the page closes.
const memory = new Map<string, string>();
function read(key: string): string | null {
  try {
    return localStorage.getItem(key) ?? memory.get(key) ?? null;
  } catch {
    return memory.get(key) ?? null;
  }
}
function write(key: string, value: string) {
  memory.set(key, value);
  try {
    localStorage.setItem(key, value);
  } catch {}
}
function remove(key: string) {
  memory.delete(key);
  try {
    localStorage.removeItem(key);
  } catch {}
}
function readOrMake(key: string): string {
  const known = read(key);
  if (known) return known;
  const made = crypto.randomUUID();
  write(key, made);
  return made;
}

const listeners = new Set<() => void>();
export const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
export const readConsent = () => read(CONSENT) as Consent | null;
/** Null forgets the answer, so the page asks again and counts nothing until then. */
export function setConsent(answer: Consent | null) {
  if (answer) write(CONSENT, answer);
  else remove(CONSENT);
  listeners.forEach((listener) => listener());
}

/** Whose link it is: /homes/<id>?ref=<member id>. A broken code counts as no code. */
export function linkRef(search = window.location.search): string | null {
  const ref = new URLSearchParams(search).get("ref");
  return ref && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(ref) ? ref : null;
}

/** What the visitor looks at: a share link, or one of the sample homes. */
export type Place = { link: string } | { homeId: string };
export const sharedFrom = (place: Place): SharedFrom =>
  "link" in place ? { link: place.link } : { home_id: place.homeId, ref: linkRef() };

/** Null until the visitor agrees, so a lead never joins visits that nobody allowed. */
export const visitorId = () => (readConsent() === "yes" ? readOrMake(VISITOR) : null);

const askedKey = (home: string) => `asked-${home}`;
/** This visitor sent the form for this home. Without "Accept" only the open page remembers it. */
export function rememberAsked(home: string) {
  if (readConsent() === "yes") write(askedKey(home), "yes");
  else memory.set(askedKey(home), "yes");
}
export const hasAsked = (home: string) => read(askedKey(home)) === "yes";

/** One visit for each home, link and day. A refresh finds the same ID, and the API counts it once. */
export function visitOf(from: SharedFrom, day = new Date().toLocaleDateString("en-CA")): Visit {
  const key = "link" in from ? `visit-${from.link}` : `visit-${from.home_id}-${from.ref ?? "direct"}`;
  const [savedDay, savedId] = (read(key) ?? "").split("|");
  const id = savedDay === day && savedId ? savedId : crypto.randomUUID();
  if (id !== savedId) write(key, `${day}|${id}`);
  return { ...from, visitor_id: readOrMake(VISITOR), visit_id: id };
}
