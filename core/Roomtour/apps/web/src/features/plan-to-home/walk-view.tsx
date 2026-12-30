"use client";

import { useEffect, useMemo, useRef } from "react";
import { homeCentre, openingsOf } from "../F4-F8/home";
import { HomeCanvas, type CanvasHandle } from "../F4-F8/home-canvas";
import { palette } from "../F4-F8/materials";
import type { SceneInput } from "../F4-F8/scene";
import { nowAt, sunAt, sunDay, dayAndNight } from "../F4-F8/sun";
import { usePrefersReducedMotion, useTokens } from "./parts/three/use-tokens";
import type { Walk } from "./parts/three/walk";
import type { WalkDesign } from "./use-walk-design";

const NOTHING = new Set<string>();
const MORNING = 10 * 60;
const events = { onSelectItem() {}, onMoveItem() {}, onPickWall() {}, onEnter() {}, onTapRoom() {} };

/** The walk in the 3D view of F4-F8: the same rooms, light and photo. The walk holds the person, and this moves the eyes. */
export function WalkView({ walk, shown, roomId, night, lamps }: {
  walk: Walk; shown: WalkDesign; roomId: string; night: boolean; lamps: boolean;
}) {
  const canvas = useRef<CanvasHandle>(null);
  const reduced = usePrefersReducedMotion();
  const tokens = useTokens();
  const colours = useMemo(() => palette(tokens), [tokens]);
  const { home, levels, design } = shown;
  const level = levels[0];
  const inside = `${level.index}-${roomId}`;

  const light = useMemo(() => {
    const { date } = nowAt(home.place.timezone), day = sunDay(home.place, date);
    const minutes = night ? dayAndNight(level, level.rooms[0], home.sharedSides, home.northDeg, day).night : MORNING;
    return { sun: sunAt(home.place, date, minutes), sunPath: day };
  }, [home, level, night]);

  // A door that leads outside stays shut, as in the walk itself, so nobody looks out of the home into nothing.
  const closed = useMemo(
    () => new Set([...design.closed, ...level.rooms.flatMap((r) => openingsOf(level, r, []).filter((o) => o.kind === "door" && o.toOutside).map((o) => o.id))]),
    [design, level],
  );

  const input = useMemo<SceneInput>(() => ({
    colours, home, levels, levelIndex: level.index, northDeg: home.northDeg,
    wallColours: design.wallColours, finishes: design.finishes, rooms: design.rooms, walls: design.walls, items: design.items,
    inside: level.rooms.some((r) => r.id === inside) ? inside : level.rooms[0].id,
    lamps, closed, selectedItem: null, badItems: NOTHING, ...light, sky: "sunny", windFromDeg: null,
  }), [colours, home, levels, level, design, inside, lamps, closed, light]);

  useEffect(() => {
    // The walk measures from the middle of its own model.
    const c = homeCentre(level), dx = walk.model.width / 2 - c.x, dz = walk.model.depth / 2 - c.y;
    let frame = 0, before = 0;
    let at: { x: number; z: number } | null = null;

    const step = (now: number) => {
      frame = 0;
      // After a rest there is no frame before this one, so the first step takes no time.
      const seconds = before ? (now - before) / 1000 : 0;
      if (walk.gliding() && !reduced && at) {
        // A short glide to the room that the person selected.
        const to = walk.pose(), t = 1 - Math.pow(0.0015, Math.min(seconds, 0.1));
        at = { x: at.x + (to.x - at.x) * t, z: at.z + (to.z - at.z) * t };
        if (Math.hypot(to.x - at.x, to.z - at.z) < 0.02) walk.arrived();
      }
      if (!walk.gliding() || reduced || !at) {
        walk.arrived();
        walk.step(seconds);
        at = walk.pose();
      }
      const { yaw, pitch } = walk.pose();
      canvas.current?.stand({ x: at.x + dx, z: at.z + dz, yaw, pitch });
      const busy = walk.gliding() || walk.moving();
      before = busy ? now : 0;
      if (busy) wake();
    };
    const wake = () => { frame ||= requestAnimationFrame(step); };
    wake();
    const stop = walk.onChange(wake);
    return () => {
      stop();
      cancelAnimationFrame(frame);
    };
  }, [walk, level, reduced]);

  // The page around it turns the head and walks, so the 3D view itself takes no pointer.
  return (
    <div className="pointer-events-none absolute inset-0">
      <HomeCanvas ref={canvas} input={input} labels={{}} events={events} compassAt="top-15" />
    </div>
  );
}
