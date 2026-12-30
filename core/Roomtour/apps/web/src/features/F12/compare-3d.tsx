"use client";

import { useMemo, useRef, useState, type ReactNode } from "react";
import { RotateCcw } from "lucide-react";
import { Choice } from "@/components/choice";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { useSettings } from "@/features/architect-panel/settings";
import { withDesign } from "@/features/F11/own-changes";
import { roomSize } from "@/features/F4-F8/format";
import { buildLevels, homeCentre, type Home, type RoomType } from "@/features/F4-F8/home";
import { HomeCanvas, type CanvasHandle } from "@/features/F4-F8/home-canvas";
import { palette } from "@/features/F4-F8/materials";
import { Segments, TimeSlider } from "@/features/F4-F8/parts";
import type { SceneInput } from "@/features/F4-F8/scene";
import { firstState } from "@/features/F4-F8/state";
import { nowAt, sunAt, sunDates, sunDay } from "@/features/F4-F8/sun";
import { useTokens } from "@/features/plan-to-home/parts/three/use-tokens";
import { en } from "@/i18n/en";
import { t as say } from "@/messages";
import { placeOf, type Building } from "./facts";
import { homeOf } from "./pair";

const t = en.compare;
const ABOVE = "above";
/** The rooms to stand in, in the order of the box. */
const ROOMS = ["living", "kitchen", "dining", "mainBedroom", "bedroom", "toilet"] as const satisfies RoomType[];
type RoomChoice = (typeof ROOMS)[number];
type Day = "today" | "june" | "december";

const NOTHING: ReadonlySet<string> = new Set();
const NO_PATH: SceneInput["sunPath"] = [];
const nothing = () => {};

/** What one side shows, without the parts that the person changes. */
function sideOf(home: Home, design: Building["units"][number]["design"]) {
  const state = withDesign(home, firstState(home), design ?? null);
  const levels = buildLevels(home, state.floors);
  const { w, d } = homeCentre(levels[0]);
  /** The largest room of each type, so a store with a wrong name does not win. */
  const rooms = Object.fromEntries(ROOMS.flatMap((type) => {
    const [room] = levels[0].rooms.filter((one) => one.type === type).sort((a, b) => b.w * b.d - a.w * a.d);
    return room ? [[type, room.id]] : [];
  })) as Partial<Record<RoomChoice, string>>;
  return { home, state, levels, rooms, closed: new Set(state.closed), across: Math.hypot(w, d) };
}

/** Both units in 3D, next to each other. The two views have one scale, one direction and one time. */
export function Compare3d({ building }: { building: Building }) {
  const sides = useMemo(() => building.units.map((unit) => sideOf(homeOf(unit, building)!, unit.design)), [building]);
  // Without an address or a north, a sun would be a guess. Both views then have the same plain light.
  const hasSun = building.units.every((unit) => placeOf(building, unit) && unit.northDeg !== null);
  // At least 18 m, as in the scene, and some space around the larger home.
  const across = Math.max(18, ...sides.map((side) => side.across)) * 1.15;
  const [view, setView] = useState<typeof ABOVE | RoomChoice>(ABOVE);
  /** The room of each side. A person can walk to a different one. */
  const [inside, setInside] = useState<(string | null)[]>([null, null]);
  const [day, setDay] = useState<Day>("today");
  const [minutes, setMinutes] = useState(10 * 60);
  const first = useRef<CanvasHandle>(null);
  const second = useRef<CanvasHandle>(null);
  const views = [first, second];
  const tokens = useTokens();
  const colours = useMemo(() => palette(tokens), [tokens]);
  const units = useSettings().unit === "ft" ? "imperial" as const : "metric" as const;

  // New units: the room of before can be a room of the wrong home.
  const [shown, setShown] = useState(sides);
  const show = (next: typeof view) => {
    setView(next);
    setInside(sides.map(({ rooms }) => (next === ABOVE ? null : (rooms[next] ?? null))));
  };
  const options = ROOMS.filter((type) => sides.every(({ rooms }) => rooms[type]));
  if (shown !== sides) {
    setShown(sides);
    show(view !== ABOVE && options.includes(view) ? view : ABOVE);
  }

  const suns = useMemo(() => sides.map(({ home: { place } }) => {
    const today = nowAt(place.timezone).date;
    const date = day === "today" ? today : sunDates(Number(today.slice(0, 4)))[day];
    return { now: sunAt(place, date, minutes), path: sunDay(place, date) };
  }), [sides, day, minutes]);

  return (
    <section aria-labelledby="compare-3d-title" className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 id="compare-3d-title" className="text-lg">{t.in3d}</h3>
            <Badge variant="secondary">{en.shared.estimate}</Badge>
          </div>
          <p className="text-sm text-muted-foreground">{t.in3dText}</p>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <div className="space-y-2">
            <Label htmlFor="compare-3d-view">{t.view}</Label>
            <Choice
              id="compare-3d-view"
              value={view}
              onValue={(next) => show(next as typeof view)}
              options={[{ value: ABOVE, label: t.fromAbove }, ...options.map((type) => ({ value: type, label: t.room[type] }))]}
            />
          </div>
          <Button variant="secondary" className="h-10 rounded-full px-4" onClick={() => {
            show(view);
            views.forEach((one) => one.current?.reset());
          }}>
            <RotateCcw />
            {say("view.reset")}
          </Button>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        {sides.map(({ home, state, levels, closed }, index) => {
          const labels: Record<string, ReactNode> = Object.fromEntries(levels[0].rooms
            .filter(({ id }) => id !== inside[index])
            .map((room) => [room.id, (
              <span key={room.id} className="flex flex-col items-center rounded-lg bg-surface-2/75 px-2 py-0.5 text-sm leading-tight whitespace-nowrap shadow-raised backdrop-blur-sm">
                <span className="font-medium">{room.name}</span>
                <span className="tabular-nums @max-xl:hidden">{roomSize(room, units)}</span>
              </span>
            )]));
          return (
            <figure key={index} className="panel min-w-0 overflow-hidden">
              <figcaption className="truncate px-4 py-3 font-medium">{building.units[index].no}</figcaption>
              <div className="relative h-56 sm:h-96">
                <HomeCanvas
                  ref={views[index]}
                  photos={false}
                  compassAt="bottom-3"
                  labels={labels}
                  input={{
                    colours, home, levels, levelIndex: 0, northDeg: state.northDeg, across, fixed: true,
                    wallColours: state.wallColours, finishes: state.finishes, rooms: state.rooms, walls: state.walls,
                    items: state.items, closed, inside: inside[index], lamps: true, selectedItem: null, badItems: NOTHING,
                    sun: hasSun ? suns[index].now : null, sunPath: hasSun ? suns[index].path : NO_PATH, sky: "sunny", windFromDeg: null,
                  }}
                  events={{
                    onView: (at) => views[1 - index].current?.follow(at),
                    onEnter: (id) => setInside((rooms) => rooms.map((room, side) => (side === index ? id : room))),
                    onSelectItem: nothing, onMoveItem: nothing, onPickWall: nothing, onTapRoom: nothing,
                  }}
                />
              </div>
            </figure>
          );
        })}
      </div>

      {hasSun ? (
        <div className="grid items-end gap-x-6 gap-y-3 sm:grid-cols-2">
          <Segments<Day> label={t.day} value={day} onChange={setDay} options={[
            { value: "today", label: t.today },
            { value: "june", label: say("sun.june") },
            { value: "december", label: say("sun.december") },
          ]} />
          <TimeSlider minutes={minutes} onChange={setMinutes} />
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">{t.noSun}</p>
      )}
    </section>
  );
}
