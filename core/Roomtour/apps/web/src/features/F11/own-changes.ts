// Only imports with a full file name, and types, so that the tests can read this file.
import { buildLevels, type Home } from "../F4-F8/home.ts";
import { mergeDesign, type HomeDesign } from "../F4-F8/plan-design.ts";
import type { HomeState } from "../F4-F8/state";

/** A copy that this person saved. With the key, a device can change it. */
export type OwnCopy = { id: string; editKey: string; consent: boolean };

/** The same key as in F4-F8/explorer.tsx, because the 3D view opens this copy. */
const copyKey = (homeId: string) => `home-copy-${homeId}`;
/** `other`: the changes are in the copy of a different person, so they have a place of their own. */
const changesKey = (homeId: string, other: string | null) => `home-changes-${homeId}${other ? `/${other}` : ""}`;

/** A browser can refuse storage, for example in private mode. The page then works until it closes. */
function read<T>(key: string): T | null {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "null") as T | null;
  } catch {
    return null;
  }
}
function write(key: string, value: unknown) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch {}
}

export const ownCopy = (homeId: string) => read<OwnCopy>(copyKey(homeId));
export const putOwnCopy = (homeId: string, copy: OwnCopy) => write(copyKey(homeId), copy);

/** The copy of a different person that this address opens. `search` is the part of the address after "?". */
export function otherCopy(homeId: string, search: string): string | null {
  const linked = new URLSearchParams(search).get("copy");
  return linked && linked !== ownCopy(homeId)?.id ? linked : null;
}

/** The home with the furniture and the colours that the business saved. */
export const withDesign = (home: Home, first: HomeState, design: HomeDesign | null): HomeState =>
  design ? { ...first, ...mergeDesign(buildLevels(home, first.floors), first, design) } : first;

/** The changes that nobody saved yet. The device keeps them, so a refresh or a different home loses nothing. */
export const keepChanges = (homeId: string, other: string | null, state: HomeState | null) =>
  write(changesKey(homeId, other), state);

export function readChanges(home: Home, other: string | null, start: HomeState): HomeState | null {
  const kept = read<Partial<HomeState>>(changesKey(home.id, other));
  if (typeof kept?.floors !== "number") return null;
  const all = { ...start, ...kept };
  // The business can correct the plan after the change.
  return withDesign(home, { ...all, rooms: start.rooms, items: start.items }, all);
}

const inOrder = (_key: string, value: unknown) =>
  value && typeof value === "object" && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1)))
    : value;

/** The same home for a person. The weather service can set the time zone by itself, so that is not a change. */
export function sameHome(a: HomeState, b: HomeState): boolean {
  if (a === b) return true;
  const text = (state: HomeState) => JSON.stringify({ ...state, place: { ...state.place, timezone: "" } }, inOrder);
  return text(a) === text(b);
}

/** The code of a business, as the API makes it. Everybody can write an address, so anything else goes away. */
const ORG_CODE = /^[A-Z]{1,3}-[A-Z2-9]{4}$/;

/**
 * The address of what the person sees. The key of the link stays, so the code of the sender stays too.
 * `org` only shows which business sent the link. It opens nothing.
 */
export function addressOf(pathname: string, plan: string | null, copy: string | null, org?: string | null): string {
  const parts = [org && ORG_CODE.test(org) && `org=${org}`, plan && `plan=${plan}`, copy && `copy=${copy}`].filter(Boolean).join("&");
  return parts ? `${pathname}?${parts}` : pathname;
}
