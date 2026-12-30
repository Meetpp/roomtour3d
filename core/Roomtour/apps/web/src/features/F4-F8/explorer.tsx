"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type DragEvent, type ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Armchair, ArrowLeft, Box, Building2, Check as Yes, Image as Picture, Lightbulb, LightbulbOff, Map as PlanIcon, Maximize, Minimize, Moon, PersonStanding, RotateCcw, Sun, Wind, X } from "lucide-react";
import { createCopy, getArea, getHomeSettings, getPlanDesign, getWeather, readCopy, savePlanDesign, updateCopy, type Area } from "@/api";
import { cn } from "@/lib/utils";
import { t } from "@/messages";
import { Choice } from "@/components/choice";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { toast } from "@/components/ui/toast";
import { useSettings } from "../architect-panel/settings";
import { useNavUser } from "../auth/session";
import { ClipButton } from "../F10/clip-dialog";
import { download, labelled } from "../F11/files";
import { pictureNames } from "../F11/pictures";
import { trackRoom } from "../F13/visit-tracker";
import { airflow } from "./airflow";
import { ChecksPanel, TRACK, type Check, type WeatherState } from "./checks-panel";
import { DesignPanel } from "./design-panel";
import { checkItem, landed, placeAt, type Item } from "./fit";
import { roomSize, type Units } from "./format";
import { fitReason, FurniturePanel } from "./furniture-panel";
import { buildLevels, type Home, type Place, type Side } from "./home";
import { HomeCanvas, type CanvasHandle } from "./home-canvas";
import { palette } from "./materials";
import { PictureColours } from "./pictures";
import { HomePanel } from "./home-panel";
import { createPoseStore } from "./mini-plan";
import { Segments } from "./parts";
import { designOf, mergeDesign, type HomeDesign } from "./plan-design";
import type { Wall } from "./looks";
import { SavePanel } from "./save-panel";
import type { SceneInput, Sky } from "./scene";
import { ImagesPanel, PlanPanel, WalkPanel, type ImageState } from "./section-panels";
import { firstState, hasBasic, setBasic, setFloors, setLook as withLook, type HomeState } from "./state";
import { dayAndNight, nowAt, roomSun, sunAt, sunDay } from "./sun";
import { checkVastu } from "./vastu";
import { OutsidePanel, OutsideView, useOutside, type PlanBuilding } from "../plan-to-home/outside";
import { TERRACE } from "../plan-to-home/parts/three/building";
import { Joystick } from "../plan-to-home/parts/joystick";
import { useTokens } from "../plan-to-home/parts/three/use-tokens";
import { useFullScreen } from "@/hooks/use-full-screen";

/** The sections of the view, in the order of the rail. */
const SECTIONS = { walk: PersonStanding, outside: Building2, checks: Sun, interior: Armchair, images: Picture, plan: PlanIcon };
type Section = keyof typeof SECTIONS;

const WALK_KEYS = ["KeyW", "KeyA", "KeyS", "KeyD", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"];
/** Here the keys have a different job: to type, to move a slider or to change a tab. */
const OWN_KEYS = "input, textarea, select, [contenteditable], [role=dialog], [role=menu], [role=tablist], [role=slider]";
const INTERIOR = ["furniture", "colours", "save"] as const;
type Interior = (typeof INTERIOR)[number];

// The rail stands beside the panel on a wide screen, and lies above it on a small one.
const WIDE = "(min-width: 64rem)";
const watchWide = (changed: () => void) => {
  const query = matchMedia(WIDE);
  query.addEventListener("change", changed);
  return () => query.removeEventListener("change", changed);
};

/** The tab that closes goes away at once. Without this, two tabs show for a moment after a fast change. */
const PANEL = "animate-[var(--animate-fade-in)] inert:hidden";

type Owned = { id: string; editKey: string; consent: boolean };
/** Our small controls are 32px high. Here a thumb hits each of them: 40px. The result badges have readable text (DESIGN.md section 15). */
const THUMB = "[&_[data-slot=input]]:h-10 [&_[data-slot=button]]:min-h-10 [&_li>button]:min-h-10 [&_[data-slot=badge]]:h-6 [&_[data-slot=badge]]:text-sm";
const NO_LABELS: Record<string, ReactNode> = {};
const NO_PATH: SceneInput["sunPath"] = [];
const AIR_ICON = { good: "text-success", medium: "text-warning", low: "text-destructive" };

const storeKey = (homeId: string) => `home-copy-${homeId}`;

function readOwned(homeId: string): Owned | null {
  try {
    return JSON.parse(localStorage.getItem(storeKey(homeId)) ?? "null") as Owned | null;
  } catch {
    return null;
  }
}
/** A browser can refuse storage, for example in private mode. The copy then works only until the page closes. */
function writeOwned(homeId: string, owned: Owned | null) {
  try {
    if (owned) localStorage.setItem(storeKey(homeId), JSON.stringify(owned));
    else localStorage.removeItem(storeKey(homeId));
  } catch {}
}
function setLink(copyId: string | null) {
  const url = new URL(location.href);
  if (copyId) url.searchParams.set("copy", copyId);
  else url.searchParams.delete("copy");
  history.replaceState(history.state, "", url);
}

/** With no answer of the weather service, use the time zone of the longitude. */
const zoneOf = (lon: number) => {
  const hours = Math.round(lon / 15);
  return hours === 0 ? "UTC" : `Etc/GMT${hours > 0 ? "-" : "+"}${Math.abs(hours)}`;
};

/**
 * `sample` is false for an uploaded plan (F1): then the "Sample" badge goes. `pagePath` is the
 * address of this page, for the link of a saved copy. With `planId`, the design is saved on that
 * plan for the whole business, except when a link opens a copy (?copy=).
 * `building` is the building of an uploaded plan: "Outside" then shows it on a lawn and on the map.
 * `startAt` is the first section, and `onSection` hears each change. `actions` stand below the name.
 */
export function Explorer({ home, sample = true, planId, pagePath = `/homes/${home.id}`, building, startAt = "checks", onSection, actions, start, kept, onState, onSaved, asksSignIn = false }: {
  home: Home; sample?: boolean; planId?: string; pagePath?: string;
  building?: PlanBuilding; startAt?: Section; onSection?: (section: Section) => void; actions?: ReactNode;
  /** Only for a share link (F11): the home as the business saved it, the changes that the device kept, and each new state. */
  start?: HomeState; kept?: HomeState | null; onState?: (state: HomeState, saved: HomeState) => void; onSaved?: (copy: Owned) => void;
  /** Only for a share link (F11): that page asks a visitor to sign in, so the buttons for an image and a clip are there. */
  asksSignIn?: boolean;
}) {
  const [state, setState] = useState<HomeState>(() => kept ?? start ?? firstState(home));
  const [hasKept] = useState(!!kept);
  const [savedState, setSavedState] = useState<HomeState | null>(null);
  const [owned, setOwned] = useState<Owned | null>(null);
  const [viewed, setViewed] = useState<string | null>(null);
  const [consent, setConsent] = useState(false);
  const [loadError, setLoadError] = useState("");
  /** The plan that keeps the design. Null for a sample home, and for the copy of a link. */
  const [designPlan] = useState(() => (planId && !new URLSearchParams(location.search).get("copy") ? planId : null));
  const [designLoad, setDesignLoad] = useState<"loading" | "failed" | "ready">("loading");
  const [designTry, setDesignTry] = useState(0);
  /** The home at the start. A new answer for the plan must not load the design again over the changes of the user. */
  const [openedHome] = useState(home);
  const [vastuHidden, setVastuHidden] = useState(false);

  const [levelIndex, setLevelIndex] = useState(0);
  const [section, setSection] = useState<Section>(startAt);
  const [interior, setInterior] = useState<Interior>("furniture");
  const wide = useSyncExternalStore(watchWide, () => matchMedia(WIDE).matches, () => true);
  const settings = useSettings();
  /** The choice in this view. Until then, the view follows the settings of the account. */
  const [chosenUnits, setUnits] = useState<Units | null>(null);
  const units = chosenUnits ?? (settings.unit === "ft" ? "imperial" : "metric");
  // A visitor with no account can look, but saves no image. This hook never redirects.
  const me = useNavUser(usePathname());
  const [image, setImage] = useState<ImageState>("idle");
  const [check, setCheck] = useState<Check>("sun");
  const [inside, setInside] = useState(startAt === "walk" || startAt === "images");
  /** The room to look down on. A new object for each request, so the same room works again. */
  const [focus, setFocus] = useState<{ id: string } | null>(null);
  const [lamps, setLamps] = useState(true);
  const [time, setTime] = useState(() => ({ date: nowAt(home.place.timezone).date, minutes: 10 * 60 }));
  const [look, setLook] = useState<Sky | "current">("current");
  const [weather, setWeather] = useState<WeatherState>({ kind: "loading" });
  const [weatherTry, setWeatherTry] = useState(0);
  const [roomId, setRoomId] = useState("0-living");
  const [side, setSide] = useState<Side>("top");
  const [selected, setSelected] = useState<string | null>(null);
  const canvas = useRef<CanvasHandle>(null);
  const { full, toggle: toggleFull } = useFullScreen();
  const [pose] = useState(createPoseStore);
  /** The new item that the user drags from the panel, and its last place. */
  const carried = useRef<{ item: Item; at: string } | null>(null);
  /** The item that the user drags in the 3D view: before the drag, and now. */
  const moved = useRef<{ from: Item; now: Item } | null>(null);
  const tokens = useTokens();
  const outside = useOutside(building);
  const outerColour = outside?.colour;
  // From the street, only the building gets the paint (`facade`), and not the kerbs and the roofs around it.
  const homeColour = section === "outside" ? null : outerColour;
  const colours = useMemo(() => {
    const all = palette(tokens);
    return homeColour ? { ...all, outside: homeColour } : all;
  }, [tokens, homeColour]);
  /** The map takes the place of the 3D view. */
  const farView = section === "outside" && outside?.show === "area" ? outside : null;
  /** The home of an uploaded plan from the street: alone, or its full building. */
  const alone = outside?.show === "unit", storeys = outside ? (alone ? 1 : outside.levels) : home.floors;
  const seen = useMemo(() => (storeys === home.floors ? home : { ...home, floors: storeys }), [home, storeys]);
  const plain = section === "outside" && !!outside;

  const change = useCallback((part: Partial<HomeState>) => setState((s) => ({ ...s, ...part })), []);

  // Open the copy of the link, or else the copy that this browser saved.
  useEffect(() => {
    let on = true;
    const mine = readOwned(home.id);
    const linked = new URLSearchParams(location.search).get("copy");
    const id = designPlan ? null : linked ?? mine?.id;
    if (id) {
      readCopy<HomeState>(home.id, id).then(
        (copy) => {
          if (!on) return;
          // A copy from before the looks has no rooms and no walls.
          const opened = { ...copy.state, rooms: copy.state.rooms ?? {}, walls: copy.state.walls ?? {} };
          if (!hasKept) setState(opened);
          setSavedState(opened);
          if (mine?.id === id) {
            setOwned(mine);
            setConsent(mine.consent);
            setLink(id);
          } else setViewed(id);
        },
        (e: Error) => on && setLoadError(t("save.loadFailed", { message: e.message })),
      );
    }
    getHomeSettings(home.id).then((s) => on && setVastuHidden(s.vastuHidden), () => {});
    return () => { on = false; };
  }, [home.id, designPlan, hasKept]);

  // Open the design that the business saved on its plan.
  useEffect(() => {
    if (!designPlan) return;
    let on = true;
    getPlanDesign<HomeDesign>(designPlan).then(
      ({ design }) => {
        if (!on) return;
        if (design) {
          const first = firstState(openedHome);
          const merged = mergeDesign(buildLevels(openedHome, first.floors), first, design);
          // The place stays: the weather service can have set its time zone.
          setState((s) => ({ ...s, ...merged }));
          setSavedState({ ...first, ...merged });
          setSelected(null);
        }
        setLoadError("");
        setDesignLoad("ready");
      },
      (e: Error) => {
        if (!on) return;
        setLoadError(t("design.loadFailed", { message: e.message }));
        setDesignLoad("failed");
      },
    );
    return () => { on = false; };
  }, [designPlan, designTry, openedHome]);

  const { lat, lon } = state.place;
  useEffect(() => {
    let on = true;
    getWeather(lat, lon).then(
      (answer) => {
        if (!on) return;
        setWeather({ kind: "ready", answer });
        // The weather service also knows the time zone of the address.
        setState((s) => s.place.lat === lat && s.place.lon === lon && s.place.timezone !== answer.data.timezone
          ? { ...s, place: { ...s.place, timezone: answer.data.timezone } } : s);
      },
      (e: Error) => on && setWeather({ kind: "error", message: e.message }),
    );
    return () => { on = false; };
  }, [lat, lon, weatherTry]);

  // The real buildings around the address. A plan without an address gets a street that is an example.
  const placed = outside ? !!outside.placing.point : false;
  const [area, setArea] = useState<{ key: string; data: Area | null } | null>(null);
  const areaKey = section === "outside" && placed ? `${lat} ${lon}` : null;
  useEffect(() => {
    if (!areaKey) return;
    let on = true;
    getArea(lat, lon).then(
      ({ data }) => on && setArea({ key: areaKey, data }),
      () => on && setArea({ key: areaKey, data: null }),
    );
    return () => { on = false; };
  }, [areaKey, lat, lon]);
  const near = area?.key === areaKey ? area : null;

  // The map can move or turn the building while this view is open. The design stays.
  const [spot, setSpot] = useState({ place: home.place, northDeg: home.northDeg });
  if (spot.place.lat !== home.place.lat || spot.place.lon !== home.place.lon || spot.northDeg !== home.northDeg) {
    setSpot({ place: home.place, northDeg: home.northDeg });
    setState((s) => ({ ...s, place: home.place, northDeg: home.northDeg }));
  }

  const levels = useMemo(() => buildLevels(home, state.floors), [home, state.floors]);
  // A terrace is on one floor only, so a building with many floors leaves it out.
  const repeated = useMemo(() => levels.map((l) => {
    const rooms = l.rooms.filter((r) => !r.balcony || r.w * r.d < TERRACE);
    return alone || !rooms.length || rooms.length === l.rooms.length ? l : { ...l, rooms };
  }), [levels, alone]);
  const level = levels[Math.min(levelIndex, levels.length - 1)];
  const room = level.rooms.find((r) => r.id === roomId) ?? level.rooms.find((r) => r.type === "living")
    ?? level.rooms.reduce((most, r) => (!r.balcony && r.w * r.d > most.w * most.d ? r : most));
  const closed = useMemo(() => new Set(state.closed), [state.closed]);

  const day = useMemo(() => sunDay(state.place, time.date), [state.place, time.date]);
  const sunNow = useMemo(() => sunAt(state.place, time.date, time.minutes), [state.place, time]);
  const sunTimes = useMemo(
    () => new Map(level.rooms.map((r) => [r.id, roomSun(level, r, home.sharedSides, state.northDeg, day)])),
    [level, home, state.northDeg, day],
  );
  const air = useMemo(
    () => new Map(level.rooms.map((r) => [r.id, airflow(level, r, home.sharedSides, closed)])),
    [level, home, closed],
  );
  const vastu = useMemo(() => checkVastu(levels, state.northDeg), [levels, state.northDeg]);
  const fits = useMemo(
    () => new Map(state.items.map((i) => {
      const l = levels.find((x) => x.rooms.some((r) => r.id === i.roomId)) ?? level;
      return [i.id, checkItem(i, l, state.items, home.ceiling)];
    })),
    [state.items, levels, level, home],
  );
  const badItems = useMemo(() => new Set([...fits].filter(([, f]) => f.fit === "no").map(([id]) => id)), [fits]);

  // The other tabs show the size of each room, without wind or rain.
  const shown = section === "checks" ? check : null;
  const now = weather.kind === "ready" ? weather.answer.data : null;
  const fromStreet = section === "outside", plan = fromStreet && !!outside;
  // The weather that a person selected stays in the other sections too. Only the sunlight check needs a clear sky.
  const sky: Sky = shown === "sun" ? "sunny" : look !== "current" ? look : shown === "weather" || fromStreet ? (now?.sky ?? "sunny") : "sunny";
  const input: SceneInput = {
    colours, home: plan ? seen : home, levels: plan ? repeated : levels, levelIndex: level.index, northDeg: state.northDeg,
    wallColours: state.wallColours, finishes: state.finishes, rooms: state.rooms, walls: state.walls,
    inside: inside ? room.id : null, outside: fromStreet, unitFloor: !plan ? state.unitFloor : alone ? null : outside.level, facade: outerColour, area: areaKey ? (near?.data ?? null) : undefined, lamps,
    items: state.items, selectedItem: selected, badItems, closed,
    sun: inside || fromStreet || check === "sun" || check === "weather" ? sunNow : null,
    sunPath: shown === "weather" || fromStreet ? NO_PATH : day,
    sky,
    showSky: fromStreet || shown === "weather" || sky !== "sunny",
    windFromDeg: shown === "air" && now ? now.windFromDeg : null,
  };

  const labels: Record<string, ReactNode> = {
    north: <span className="rounded-full bg-surface-2/75 px-1.5 text-sm font-medium shadow-raised backdrop-blur-sm">{t("view.north")}</span>,
  };
  // One short value on each room. The panel has the details, such as the hours of the sun.
  for (const r of level.rooms) {
    // The smaller part of an L shape has no label of its own.
    if (r.partOf) continue;
    const { minutes } = sunTimes.get(r.id)!, score = air.get(r.id)!;
    const rule = vastuHidden ? undefined : vastu.find((v) => v.id === r.id);
    const value = {
      sun: minutes
        ? <><Sun aria-hidden className="text-warning" />{t("sun.hourCount", { hours: (minutes / 60).toFixed(1) })}</>
        : t("sun.noneShort"),
      air: <><Wind aria-hidden className={AIR_ICON[score]} />{t(`air.${score}`)}</>,
      weather: null,
      vastu: rule && (rule.result === "match" || rule.result === "noMatch") && (
        <>{rule.result === "match" ? <Yes aria-hidden className="text-success" /> : <X aria-hidden className="text-destructive" />}{t(rule.result === "match" ? "vastu.match" : "vastu.noMatchShort")}</>
      ),
      size: roomSize(r, units),
    }[shown ?? "size"];
    labels[r.id] = (
      <span className="flex flex-col items-center rounded-lg bg-surface-2/75 px-2 py-0.5 text-sm leading-tight whitespace-nowrap text-foreground shadow-raised backdrop-blur-sm">
        <span className="font-medium">{r.name}</span>
        {value && <span className="flex items-center gap-1 tabular-nums @max-xl:hidden [&>svg]:size-3">{value}</span>}
      </span>
    );
  }

  const before = savedState ?? start ?? firstState(home);
  useEffect(() => onState?.(state, before), [state, before, onState]);
  const dirty = designPlan
    ? JSON.stringify(designOf(state)) !== JSON.stringify(designOf(before))
    : JSON.stringify(state) !== JSON.stringify(before) || (!!owned && consent !== owned.consent);

  async function saveDesign(plan: string) {
    await savePlanDesign(plan, designOf(state));
    setSavedState(state);
  }

  async function save() {
    let next: Owned;
    if (owned) {
      await updateCopy(home.id, owned.id, owned.editKey, state, consent);
      next = { ...owned, consent };
    } else {
      next = { ...(await createCopy(home.id, state, consent)), consent };
    }
    writeOwned(home.id, next);
    setLink(next.id);
    setOwned(next);
    setViewed(null);
    setSavedState(state);
    setLoadError("");
    onSaved?.(next);
  }

  function startAgain() {
    // A saved copy stays: the changes are saved only when the user selects "Save".
    setState(start ?? firstState(home));
    setSelected(null);
    if (viewed) {
      setViewed(null);
      setSavedState(null);
      setLink(null);
    }
  }

  function moveTo(place: Omit<Place, "timezone">) {
    setWeather({ kind: "loading" });
    change({ place: { name: place.name.slice(0, 400), lat: place.lat, lon: place.lon, timezone: zoneOf(place.lon) } });
  }

  function paint(room: string, sides: Side[], hex: string | null) {
    setState((s) => {
      const next = { ...s.wallColours };
      for (const side of sides) {
        if (hex) next[`${room}:${side}`] = hex;
        else delete next[`${room}:${side}`];
      }
      return { ...s, wallColours: next };
    });
  }

  function design(sides: Side[], part: Wall) {
    setState((s) => ({ ...s, walls: { ...s.walls, ...Object.fromEntries(sides.map((x) => [`${room.id}:${x}`, { ...s.walls[`${room.id}:${x}`], ...part }])) } }));
  }

  function moveItem(id: string, x: number, y: number) {
    const from = moved.current?.from ?? state.items.find((i) => i.id === id);
    if (!from) return;
    const target = level.rooms.find((r) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.d);
    const now = { ...from, x, y, roomId: target?.id ?? moved.current?.now.roomId ?? from.roomId };
    moved.current = { from, now };
    putItem(now);
  }
  function putItem(item: Item) {
    setState((s) => ({ ...s, items: s.items.map((i) => (i.id === item.id ? item : i)) }));
    setRoomId(item.roomId);
  }
  const whyNot = (item: Item) =>
    fitReason(checkItem(item, level, state.items, home.ceiling), level.rooms.find((r) => r.id === item.roomId) ?? room, units);
  /** An item that does not fit goes back to its place before the drag. */
  function dropItem() {
    const held = moved.current;
    moved.current = null;
    if (!held || landed(held.now, held.from, level, state.items, home.ceiling) === held.now) return;
    putItem(held.from);
    toast.add({ title: t("fit.wentBack", { name: held.from.name }), description: whyNot(held.now) });
  }

  /** Show the carried item in the room below the pointer. */
  function carry(event: DragEvent) {
    const held = carried.current;
    if (!held) return;
    const at = canvas.current?.floorAt(event);
    // Inside a room, the item stays in that room.
    const target = at && (inside ? room : level.rooms.find((r) => at.x >= r.x && at.x <= r.x + r.w && at.y >= r.y && at.y <= r.y + r.d));
    if (!target) return letGo();
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
    const item = { ...held.item, roomId: target.id, ...placeAt(held.item, target, at.x, at.y) };
    const place = `${item.roomId} ${item.x} ${item.y} ${item.rot}`;
    // The browser sends this event also when the pointer does not move.
    if (place === held.at) return;
    carried.current = { item, at: place };
    setState((s) => ({ ...s, items: [...s.items.filter((i) => i.id !== item.id), item] }));
  }
  function letGo() {
    const held = carried.current;
    if (!held?.at) return;
    held.at = "";
    setState((s) => ({ ...s, items: s.items.filter((i) => i.id !== held.item.id) }));
  }
  function drop(event: DragEvent) {
    const held = carried.current;
    if (!held?.at) return;
    event.preventDefault();
    if (!landed(held.item, null, level, state.items, home.ceiling)) {
      letGo();
      carried.current = null;
      toast.add({ title: t("fit.notPlaced", { name: held.item.name }), description: whyNot(held.item) });
      return;
    }
    carried.current = null;
    setRoomId(held.item.roomId);
    setSelected(held.item.id);
  }

  function openSection(next: Section) {
    setSection(next);
    onSection?.(next);
    setSelected(null);
    // Plan keeps the view.
    if (next === "walk" || next === "images") setInside(true);
    if (next === "outside" || next === "checks") setInside(false);
    if (next === "interior") showInterior(interior);
    // The view of one room from above is only for its furniture.
    else if (section === "interior") canvas.current?.reset();
  }
  /** Furniture shows the room from above, and the colours show it from inside. "Save" keeps the view. */
  function showInterior(next: Interior) {
    setInterior(next);
    setSelected(null);
    if (next === "colours") setInside(true);
    if (next === "furniture") { setInside(false); setFocus({ id: room.id }); }
  }
  function openInterior(next: Interior) {
    setSection("interior");
    onSection?.("interior");
    setInterior(next);
  }
  const goTo = (id: string) => { setRoomId(id); setSelected(null); };
  const setMinutes = (minutes: number) => setTime((now) => ({ ...now, minutes }));
  const showFurniture = (on: boolean) => { setSelected(null); setState((s) => setBasic(home, s, on)); };
  // After the scene has the new state, because that can move the camera too.
  useEffect(() => { if (focus) canvas.current?.above(focus.id); }, [focus]);
  /** The panel is about one room, so its name stands above the view and not on the floor. */
  const oneRoom = !inside && section === "interior" && interior === "furniture";

  const sections = Object.keys(SECTIONS) as Section[];

  // The keys walk while a person is in a room.
  useEffect(() => {
    if (!inside) return;
    const down = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey || !WALK_KEYS.includes(event.code)) return;
      if ((event.target as HTMLElement | null)?.closest?.(OWN_KEYS)) return;
      event.preventDefault();
      canvas.current?.walk.press(event.code);
    };
    const up = (event: KeyboardEvent) => canvas.current?.walk.release(event.code);
    const stop = () => canvas.current?.walk.halt();
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", stop);
    document.addEventListener("visibilitychange", stop);
    return () => {
      stop();
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", stop);
      document.removeEventListener("visibilitychange", stop);
    };
  }, [inside]);

  async function saveImage() {
    setImage("busy");
    try {
      const picture = canvas.current?.picture();
      if (!picture) throw new Error("No picture");
      const text = { name: home.name, code: null, estimate: t("label.estimate"), sample: sample ? t("label.sample") : null };
      download(await labelled(picture, text, tokens, pictureNames(home.name, ["3D view"])[0]));
      setImage("saved");
    } catch {
      setImage("failed");
    }
  }
  useEffect(() => {
    if (image !== "saved") return;
    const timer = setTimeout(() => setImage("idle"), 4000);
    return () => clearTimeout(timer);
  }, [image]);

  return (
    <PictureColours value={colours}>
    <div className={cn("flex flex-col gap-4 px-4 pb-4 lg:min-h-0 lg:flex-1 lg:flex-row-reverse", THUMB)}>
      {/* On a small screen the view stays at the top while the panel scrolls. Its row of buttons goes out of the screen. */}
      <div className={cn("overflow-hidden", full ? "fixed inset-0 z-50 bg-background"
        : "panel relative h-[52dvh] shrink-0 max-lg:sticky max-lg:-top-[14dvh] max-lg:z-10 lg:h-auto lg:min-w-0 lg:flex-1 lg:shrink")}
        onDragOver={carry} onDrop={drop} onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) letGo(); }}>
        {farView ? <OutsideView outside={farView} sun={sunNow} /> : <HomeCanvas ref={canvas} input={input} labels={plain ? NO_LABELS : oneRoom ? { ...labels, [room.id]: null } : labels} spin={plain && !!outside?.spin} events={{
          onSelectItem: (id) => {
            setSelected(id);
            const item = id && state.items.find((i) => i.id === id);
            if (item) {
              setRoomId(item.roomId);
              openInterior("furniture");
            }
          },
          onMoveItem: moveItem,
          onDropItem: dropItem,
          onPickWall: (key) => {
            const [id, wall] = key.split(":");
            setRoomId(id);
            setSide(wall as Side);
            setSelected(null);
            openInterior("colours");
          },
          onPose: pose.set,
          onEnter: (id) => { setRoomId(id); setSelected(null); },
          onTapRoom: (id) => trackRoom(level.rooms.find((r) => r.id === id)?.name ?? id),
        }} />}
        {!farView && <div className="pointer-events-none absolute inset-x-3 top-3 flex flex-wrap items-center gap-2 *:pointer-events-auto">
          {/* In "Walk" the person is always inside. */}
          {section !== "walk" && !plain && (
            <Button variant="secondary" className="h-control rounded-full" aria-pressed={inside} onClick={() => { setInside(!inside); setSelected(null); }}>
              {inside ? <Box /> : <PersonStanding />}{t(inside ? "view.above" : "view.inside")}
            </Button>
          )}
          {inside && (
            <>
              {(["day", "night"] as const).map((k) => (
                <Button key={k} variant="secondary" className="h-control rounded-full aria-pressed:bg-surface-3 aria-pressed:text-accent" aria-pressed={(k === "day") === sunNow.altitude > -4}
                  onClick={() => {
                    const times = dayAndNight(level, room, home.sharedSides, state.northDeg, day);
                    setTime({ date: time.date, minutes: times[k] });
                    // Look at the window with the sun. At night the view stays, so a person can compare.
                    if (k === "day" && times.side) canvas.current?.faceSun(room.id, times.side, sunAt(state.place, time.date, times.day));
                  }}>
                  {k === "day" ? <Sun /> : <Moon />}{t(`view.${k}`)}
                </Button>
              ))}
              <Button variant="secondary" className="h-control rounded-full" aria-pressed={lamps} onClick={() => setLamps(!lamps)}>
                {lamps ? <Lightbulb /> : <LightbulbOff />}{t(lamps ? "view.lampsOn" : "view.lampsOff")}
              </Button>
            </>
          )}
          <div className="ml-auto flex items-center gap-2">
            {levels.length > 1 && (!fromStreet || inside) && (
              <Choice
                aria-label={t("view.floor")}
                className="w-auto bg-surface-2 dark:bg-surface-2"
                value={String(level.index)}
                onValue={(next) => { setLevelIndex(Number(next)); setSelected(null); }}
                options={levels.map((l) => ({ value: String(l.index), label: l.name }))}
              />
            )}
            <Choice
              aria-label={t("units.label")}
              className="w-auto shrink-0 bg-surface-2 dark:bg-surface-2"
              value={units}
              onValue={(next) => setUnits(next as Units)}
              options={[
                { value: "metric", label: t("units.metric") },
                { value: "imperial", label: t("units.imperial") },
              ]}
            />
            <Button variant="secondary" size="icon" className="size-control rounded-full" aria-label={t("view.reset")} title={t("view.reset")} onClick={() => canvas.current?.reset()}>
              <RotateCcw />
            </Button>
            <Button variant="secondary" size="icon" className="size-control rounded-full" aria-pressed={full}
              aria-label={t(full ? "view.fullClose" : "view.fullOpen")} title={t(full ? "view.fullClose" : "view.fullOpen")} onClick={toggleFull}>
              {full ? <Minimize /> : <Maximize />}
            </Button>
          </div>
          {(inside || oneRoom) && (
            // A row of its own, so that the controls do not move.
            <p aria-live="polite" className="pointer-events-none! flex w-full justify-center">
              <span className="flex flex-col items-center rounded-2xl bg-surface-2 px-4 py-1.5 text-sm shadow-raised">
                <span className="font-medium">{room.name}</span>
                <span className="text-sm text-muted-foreground tabular-nums">{roomSize(room, units)}</span>
              </span>
            </p>
          )}
        </div>}
        {inside && (
          // Only a device with a touch screen needs it. The others have keys.
          <div className="absolute bottom-14 left-3 hidden any-pointer-coarse:block">
            <Joystick onPush={(x, y) => canvas.current?.walk.push(x, y)} />
          </div>
        )}
        {inside && section !== "walk" && <p className="pointer-events-none absolute bottom-12 left-3 max-w-56 any-pointer-coarse:hidden rounded-lg bg-background/70 px-2 py-1 text-sm">{t("view.insideHelp")}</p>}
        <div className="pointer-events-none absolute right-3 bottom-3 flex gap-2">
          {/* The street and the hills at the window are the same for each address. */}
          {inside && <Badge variant="secondary">{t("label.sampleView")}</Badge>}
          <Badge title={t("label.estimateHelp")} className="bg-surface-2 text-warning">{t("label.estimate")}</Badge>
          {sample && <Badge variant="secondary">{t("label.sample")}</Badge>}
        </div>
      </div>

      <aside className="panel flex shrink-0 flex-col overflow-hidden lg:min-h-0 lg:w-104">
        <Tabs value={section} onValueChange={(v) => openSection(v as Section)} orientation={wide ? "vertical" : "horizontal"} className="min-h-0 flex-1 gap-0">
          <TabsList aria-label={t("tab.sections")}
            className={cn("grid w-full shrink-0 grid-cols-3 gap-1 rounded-none border-b border-border bg-transparent p-2 group-data-horizontal/tabs:h-auto sm:grid-cols-6 lg:flex lg:w-24 lg:justify-start lg:border-r lg:border-b-0 lg:group-data-vertical/tabs:h-auto")}>
            {sections.map((k) => {
              const Icon = SECTIONS[k];
              return (
                <TabsTrigger key={k} value={k}
                  // F13 counts these.
                  data-track={k === "outside" ? "area" : k === "checks" ? TRACK[check] : k === "interior" && interior !== "save" ? interior : undefined} data-track-action={k === "walk" ? "walk_inside" : undefined}
                  className="h-16 flex-none flex-col justify-center gap-1 rounded-2xl px-0 text-xs group-data-vertical/tabs:justify-center hover:bg-surface-hover data-active:bg-accent-muted data-active:text-accent group-data-[variant=default]/tabs-list:data-active:shadow-none dark:data-active:border-transparent dark:data-active:bg-accent-muted dark:data-active:text-accent">
                  <Icon className="size-5" />{t(`tab.${k}`)}
                </TabsTrigger>
              );
            })}
          </TabsList>
          <div className="flex min-h-0 min-w-0 flex-1 flex-col">
            <div className="border-b border-border p-4">
              {/* The list needs an account. The page of a share link (F11) and an uploaded plan have a way back of their own. */}
              {me && pagePath === `/homes/${home.id}` && (
                <Link href="/homes" className="inline-flex min-h-10 items-center gap-1.5 rounded-sm text-sm text-accent hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
                  <ArrowLeft aria-hidden className="size-4" />{t("homes.all")}
                </Link>
              )}
              <h1 className="text-xl break-words">{home.name}</h1>
              <p className="truncate text-sm text-muted-foreground" title={state.place.name}>{state.place.name}</p>
              {actions && <div className="mt-3 flex flex-wrap items-center gap-2">{actions}</div>}
            </div>
            <div className="min-h-0 flex-1 space-y-4 p-4 lg:overflow-y-auto">
              {viewed && <p className="rounded-2xl bg-surface-2 p-3 text-sm">{t("save.viewer")}</p>}
              {loadError && <Alert variant="destructive"><AlertDescription>
                <p>{loadError}</p>
                {designPlan && (
                  <Button variant="outline" className="mt-2 h-10 rounded-full" disabled={designLoad === "loading"}
                    onClick={() => { setDesignLoad("loading"); setDesignTry((n) => n + 1); }}>
                    {designLoad === "loading" && <Spinner aria-hidden />}{t("design.retry")}
                  </Button>
                )}
              </AlertDescription></Alert>}
              <TabsContent value="walk" className={PANEL}>
                <WalkPanel level={level} room={room} onRoom={goTo} pose={pose} minutes={time.minutes} onMinutes={setMinutes}
                  furniture={hasBasic(state)} onFurniture={showFurniture} />
              </TabsContent>
              <TabsContent value="outside" className={PANEL}>
                {outside ? <OutsidePanel outside={outside} around={!placed ? "example" : !near ? "loading" : !near.data ? "failed" : near.data.buildings.length ? "real" : "empty"} minutes={time.minutes} onMinutes={setMinutes} /> : (
                  <>
                    <h2 className="text-lg">{t("outside.title")}</h2>
                    <p className="mt-1 mb-5 text-sm text-muted-foreground">{t("outside.example")}</p>
                    <HomePanel home={home} level={level} state={state} onChange={change} onPlace={moveTo}
                      onFloors={(floors) => { setState((s) => setFloors(home, s, floors)); setLevelIndex((i) => Math.min(i, floors - 1)); }} />
                  </>
                )}
              </TabsContent>
              <TabsContent value="checks" className={PANEL}>
                <ChecksPanel home={home} level={level} northDeg={state.northDeg} place={state.place} units={units}
                  check={check} onCheck={setCheck} onAddress={() => { outside?.setShow("area"); openSection("outside"); }}
                  date={time.date} minutes={time.minutes} onTime={(date, minutes) => setTime({ date, minutes })}
                  sunNow={sunNow} sunTimes={sunTimes} airflow={air} closed={closed}
                  onToggleOpening={(id) => change({ closed: closed.has(id) ? state.closed.filter((c) => c !== id) : [...state.closed, id] })}
                  weather={weather} onRetryWeather={() => { setWeather({ kind: "loading" }); setWeatherTry((n) => n + 1); }}
                  look={look === "current" && !now ? "sunny" : look} onLook={setLook} vastu={vastu} vastuHidden={vastuHidden} />
              </TabsContent>
              <TabsContent value="interior" className={`${PANEL} space-y-4`}>
                <h2 className="text-lg">{t("tab.interior")}</h2>
                <Segments label={t("tab.interior")} value={interior} onChange={showInterior}
                  options={INTERIOR.map((value) => ({ value, label: t(`tab.${value}`), track: value === "save" ? undefined : value }))} />
                {interior === "furniture" && (
                  <FurniturePanel home={home} level={level} room={room} onRoom={(id) => { goTo(id); setFocus({ id }); }}
                    items={state.items} fits={fits} units={units} selected={selected} onSelect={setSelected}
                    onItems={(f) => setState((s) => ({ ...s, items: f(s.items) }))}
                    onDrag={(item) => { carried.current = { item, at: "" }; }}
                    basic={hasBasic(state)} onBasic={showFurniture} />
                )}
                {interior === "colours" && (
                  <DesignPanel level={level} room={room} side={side} northDeg={state.northDeg} state={state} onRoom={setRoomId}
                    onSide={(s) => { setSide(s); canvas.current?.face(room.id, s); }}
                    onLook={(look, all) => { setSelected(null); setState((s) => withLook(home, level, s, all ? level.rooms.map((r) => r.id) : [room.id], look)); }}
                    onWall={design} onPaint={(sides, hex) => paint(room.id, sides, hex)}
                    onFinish={(finish) => change({ finishes: { ...state.finishes, [room.id]: finish } })}
                    onRoomLook={(part) => setState((s) => ({ ...s, rooms: { ...s.rooms, [room.id]: { ...(s.rooms[room.id] ?? { look: "warm", feature: "top" }), ...part } } }))} />
                )}
                {interior === "save" && (
                  <SavePanel design={designPlan ? designLoad : undefined} saved={designPlan ? !!savedState : !!owned} viewer={!!viewed} dirty={dirty}
                    consent={consent} onConsent={setConsent} onSave={designPlan ? () => saveDesign(designPlan) : save} onFresh={startAgain}
                    link={owned ? `${location.origin}${pagePath}${pagePath.includes("?") ? "&" : "?"}copy=${owned.id}` : null} />
                )}
              </TabsContent>
              <TabsContent value="images" className={PANEL}>
                <ImagesPanel level={level} room={room} onRoom={(id) => { goTo(id); setInside(true); }} minutes={time.minutes} onMinutes={setMinutes}
                  image={image} onSave={saveImage} canSave={!!me || asksSignIn} clip={<ClipButton home={home} level={level} state={state} sample={sample} />} />
              </TabsContent>
              <TabsContent value="plan" className={PANEL}>
                <PlanPanel level={level} units={units} />
              </TabsContent>
            </div>
          </div>
        </Tabs>
      </aside>
    </div>
    </PictureColours>
  );
}
