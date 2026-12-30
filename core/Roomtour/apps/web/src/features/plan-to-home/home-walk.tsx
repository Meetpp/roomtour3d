"use client";

// Not on a page now: /walk opens the viewer of F4-F8 (plan-explorer.tsx), which has the same rooms, light and photo.

import { useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { Lightbulb, LightbulbOff, Maximize, Minimize, Moon, Sun } from "lucide-react";
import type { PlanHome } from "@/api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { en } from "@/i18n/en";
import { cn } from "@/lib/utils";
import { t } from "@/messages";
import { furnishingOf, placeInWalk } from "./furnish-walk";
import { FloorPlan } from "./parts/floor-plan";
import { Joystick } from "./parts/joystick";
import { MapButton } from "./parts/map/map-button";
import type { Site } from "./parts/map/property-map";
import { Screen } from "./parts/screen";
import { CanvasSkeleton } from "./parts/three/canvas-frame";
import { createWalk, type Walk } from "./parts/three/walk";
import { roomKind } from "./room-kind";
import { areaSqm, type Home } from "./sample";
import { useWalkDesign } from "./use-walk-design";

/** A plan that a person uploaded. */
type RealPlan = { home: Home; id: string; floors: number | null; unitFloor: number | null };

const WalkView = dynamic(
  () => import("./walk-view").then((m) => m.WalkView),
  { ssr: false, loading: () => <CanvasSkeleton label="Stepping inside" /> }
);

/** Screen pixels to radians. A full drag across a phone turns about half way. */
const SENSITIVITY = 0.005;
const LETTERS = ["KeyW", "KeyA", "KeyS", "KeyD"];
const ARROWS = ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"];

export function HomeWalk({ plan, planHome, site }: { plan: RealPlan; planHome: PlanHome; site: Site }) {
  const home = plan.home;
  const [walk] = useState(() => createWalk(home, home.rooms.find((r) => roomKind(r) === "living")?.id));
  const [roomId, setRoomId] = useState(walk.roomId);
  const [night, setNight] = useState(false);
  const [lamps, setLamps] = useState(true);
  const [dragging, setDragging] = useState(false);
  const last = useRef<{ x: number; y: number } | null>(null);
  const controls = useRef<HTMLElement>(null);
  const view = useRef<HTMLDivElement>(null);
  const [full, setFull] = useState(false);
  const room = home.rooms.find((r) => r.id === roomId) ?? home.rooms[0];
  const windows = room.openings.filter((o) => o.kind === "window").length;

  const { shown, failed } = useWalkDesign(plan.id, planHome);
  const items = useMemo(() => shown ? placeInWalk(shown.levels[0], shown.design.items, walk.model) : [], [shown, walk]);
  useEffect(() => {
    if (shown) walk.furnish(furnishingOf(shown.levels[0], shown.design, items, walk.model));
  }, [walk, items, shown]);

  useEffect(() => walk.onChange(() => setRoomId(walk.roomId())), [walk]);

  useEffect(() => {
    const down = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest?.("input, textarea, select, [contenteditable], [role=dialog], [role=menu]")) return;
      // The letters walk from everywhere. An arrow scrolls the page, until the person is in the 3D view.
      const ours =
        LETTERS.includes(event.code) ||
        (ARROWS.includes(event.code) && controls.current?.contains(target));
      if (!ours) return;
      event.preventDefault();
      walk.press(event.code);
    };
    const up = (event: KeyboardEvent) => walk.release(event.code);
    const stop = () => walk.stop();
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", stop);
    document.addEventListener("visibilitychange", stop);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", stop);
      document.removeEventListener("visibilitychange", stop);
      walk.stop();
    };
  }, [walk]);

  useEffect(() => {
    // Also when the person leaves with Escape or with a control of the browser.
    const changed = () => setFull(document.fullscreenElement === view.current);
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") setFull(false); };
    document.addEventListener("fullscreenchange", changed);
    window.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("fullscreenchange", changed);
      window.removeEventListener("keydown", escape);
    };
  }, []);

  const toggleFull = () => {
    setFull(!full);
    if (document.fullscreenElement) void document.exitFullscreen();
    // The view fills the page at once. An iPhone and some other browsers do not go further than that.
    else if (!full) view.current?.requestFullscreen?.().catch(() => {});
  };

  const onPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (last.current) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    last.current = { x: event.clientX, y: event.clientY };
    setDragging(true);
  };

  const onPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!last.current || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
    const dx = event.clientX - last.current.x;
    const dy = event.clientY - last.current.y;
    last.current = { x: event.clientX, y: event.clientY };
    walk.look(-dx * SENSITIVITY, -dy * SENSITIVITY);
  };

  const endDrag = () => {
    last.current = null;
    setDragging(false);
  };

  return (
    <Screen
      title="Walk inside"
      description="Walk through the home the way a buyer does, from room to room."
      actions={<MapButton home={home} site={site} />}
    >
      <div className="grid gap-6 lg:grid-cols-[1fr_22rem]">
        <section ref={controls} aria-label="Walk inside" className="min-w-0 space-y-4">
          <div ref={view} className={cn("panel overflow-hidden", full ? "fixed inset-0 z-50 h-dvh rounded-none!" : "relative h-128")}>
            <div
              role="application"
              aria-label={`You are in ${room.name}. Use W, A, S, D or the up and down arrows to walk. Use the left and right arrows, or drag, to turn.`}
              tabIndex={0}
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={endDrag}
              onPointerCancel={endDrag}
              className={cn(
                "absolute inset-0 touch-none rounded-2xl bg-surface-2",
                "focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset",
                dragging ? "cursor-grabbing" : "cursor-grab"
              )}
            >
              {shown ? (
                <WalkView walk={walk} shown={shown} roomId={room.id} night={night} lamps={lamps} />
              ) : (
                <CanvasSkeleton label="Stepping inside" />
              )}
            </div>

            <div className="absolute top-3 right-36 left-3 flex flex-wrap gap-2">
              {[false, true].map((dark) => (
                <Button key={String(dark)} variant="secondary" aria-pressed={night === dark} onClick={() => setNight(dark)}
                  className="h-control rounded-full aria-pressed:bg-surface-3 aria-pressed:text-accent">
                  {dark ? <Moon /> : <Sun />}{t(dark ? "view.night" : "view.day")}
                </Button>
              ))}
              <Button variant="secondary" aria-pressed={lamps} onClick={() => setLamps(!lamps)} className="h-control rounded-full">
                {lamps ? <Lightbulb /> : <LightbulbOff />}{t(lamps ? "view.lampsOn" : "view.lampsOff")}
              </Button>
            </div>

            <div className="pointer-events-none absolute top-3 right-3 flex items-center gap-2">
              <Badge variant="secondary">{en.shared.estimate}</Badge>
              <Button variant="secondary" size="icon" className="pointer-events-auto size-control rounded-full"
                aria-label={full ? "Leave full screen" : "Full screen"} title={full ? "Leave full screen" : "Full screen"} onClick={toggleFull}>
                {full ? <Minimize /> : <Maximize />}
              </Button>
            </div>

            <div className="pointer-events-none absolute inset-x-0 bottom-0 flex items-end justify-between gap-3 p-4">
              <div className="mb-9 min-w-0 rounded-2xl bg-background/70 px-4 py-2 sm:mb-0" aria-live="polite">
                <p className="text-lg font-medium break-words">{room.name}</p>
                <p className="text-xs text-muted-foreground">
                  {areaSqm(room).toFixed(1)} m² · {windows} {windows === 1 ? "window" : "windows"}
                </p>
              </div>
              <div className="pointer-events-auto shrink-0">
                <Joystick onPush={walk.push} />
              </div>
            </div>
          </div>

          {failed && (
            <p role="status" className="text-sm text-warning">
              We could not load your saved design. The walk shows the basic furniture.
            </p>
          )}

          <p className="text-sm text-muted-foreground">
            Drag to look around. Walk with the joystick, or with W, A, S and D. After a click in the
            view, the arrow keys also walk and turn.
          </p>

          <ul aria-label="Rooms" className="flex flex-wrap gap-2">
            {home.rooms.map((one) => (
              <li key={one.id}>
                <Button
                  variant={one.id === room.id ? "secondary" : "outline"}
                  aria-pressed={one.id === room.id}
                  className="h-10 rounded-full px-4"
                  onClick={() => walk.goTo(one.id)}
                >
                  {one.name}
                </Button>
              </li>
            ))}
          </ul>
        </section>

        <section className="panel h-96 overflow-hidden p-6 lg:h-128">
          <div className="flex h-full flex-col gap-4">
            <h2 className="text-sm font-medium">Where you are</h2>
            <div className="min-h-0 flex-1">
              <FloorPlan home={home} selectedId={room.id} onSelect={walk.goTo}>
                <Marker walk={walk} />
              </FloorPlan>
            </div>
          </div>
        </section>
      </div>
    </Screen>
  );
}

/** The person on the plan. The point shows where they look. It moves without a React render. */
function Marker({ walk }: { walk: Walk }) {
  const mark = useRef<SVGGElement>(null);
  const { width, depth } = walk.model;
  const size = Math.max(width, depth) * 3;

  useEffect(() => {
    const draw = () => {
      const { x, z, yaw } = walk.pose();
      const turn = (-yaw * 180) / Math.PI;
      mark.current?.setAttribute(
        "transform",
        `translate(${(x + width / 2) * 100} ${(z + depth / 2) * 100}) rotate(${turn}) scale(${size})`
      );
    };
    draw();
    return walk.onChange(draw);
  }, [walk, width, depth, size]);

  return (
    <g ref={mark} className="pointer-events-none">
      <path d="M0 -2 L0.85 -0.5 H-0.85 Z" className="fill-foreground" />
      <circle r={1} className="fill-foreground stroke-background" strokeWidth={0.25} />
    </g>
  );
}
