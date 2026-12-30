"use client";

import { useEffect, useRef } from "react";
import { cn } from "@/lib/utils";
import { t } from "@/messages";
import { KIND_VAR, roomKind } from "../plan-to-home/room-kind";
import { homeCentre, openingsOf, type Level } from "./home";
import type { Pose } from "./scene";

/** The last place of the person. The 3D view changes it at each drawing, without a React render. */
export function createPoseStore() {
  let pose: Pose | null = null;
  const listeners = new Set<(pose: Pose | null) => void>();
  return {
    set(next: Pose | null) {
      pose = next;
      for (const listener of listeners) listener(pose);
    },
    /** Calls `listener` now and at each change. */
    follow(listener: (pose: Pose | null) => void) {
      listeners.add(listener);
      listener(pose);
      return () => { listeners.delete(listener); };
    },
  };
}
export type PoseStore = ReturnType<typeof createPoseStore>;

/** The floor as a drawing. `pose` shows the person in the home, and `names` writes the name in each room that has the space. */
export function MiniPlan({ level, selected, onRoom, pose, names = false }: {
  level: Level;
  selected?: string;
  /** The room names below the drawing do the same, so a keyboard needs no way into the drawing. */
  onRoom?: (id: string) => void;
  pose?: PoseStore;
  names?: boolean;
}) {
  const c = homeCentre(level);
  const left = c.x - c.w / 2, top = c.y - c.d / 2, edge = 0.2;
  const text = Math.max(c.w, c.d) / 32;

  return (
    <div className="rounded-2xl bg-surface-2 p-3">
      <svg viewBox={`${left - edge} ${top - edge} ${c.w + edge * 2} ${c.d + edge * 2}`} className="block max-h-72 w-full" role="img" aria-label={t("plan.drawing")}>
        {level.rooms.map((r) => {
          const colour = KIND_VAR[roomKind(r)], on = r.id === selected;
          return (
            <g key={r.id} onClick={onRoom && (() => onRoom(r.id))} className={cn(onRoom && "cursor-pointer")}>
              <title>{r.name}</title>
              <rect x={r.x} y={r.y} width={r.w} height={r.d} fill={colour} fillOpacity={on ? 0.4 : 0.15} stroke="var(--foreground)" strokeWidth={0.1} />
              {names && r.name.length * text * 0.6 < r.w && text * 1.5 < r.d && (
                <text x={r.x + r.w / 2} y={r.y + r.d / 2} textAnchor="middle" dominantBaseline="middle" fontSize={text} className="fill-foreground">{r.name}</text>
              )}
            </g>
          );
        })}
        {level.rooms.flatMap((r) => openingsOf(level, r, []).map((o) => {
          const flat = o.side === "top" || o.side === "bottom", half = o.width / 2;
          return (
            <line key={`${r.id}-${o.id}`} x1={flat ? o.x - half : o.x} x2={flat ? o.x + half : o.x} y1={flat ? o.y : o.y - half} y2={flat ? o.y : o.y + half}
              stroke={o.kind === "window" ? "var(--muted-foreground)" : "var(--surface-2)"} strokeWidth={0.16} />
          );
        }))}
        {pose && <Marker pose={pose} size={Math.max(c.w, c.d) / 45} />}
      </svg>
    </div>
  );
}

/** The person, with the direction of the eyes. */
function Marker({ pose, size }: { pose: PoseStore; size: number }) {
  const mark = useRef<SVGGElement>(null);
  useEffect(() => pose.follow((at) => {
    mark.current?.setAttribute("visibility", at ? "visible" : "hidden");
    if (at) mark.current?.setAttribute("transform", `translate(${at.x} ${at.y}) rotate(${at.angle}) scale(${size})`);
  }), [pose, size]);

  return (
    <g ref={mark} visibility="hidden" className="pointer-events-none">
      <path d="M0 0 L5 -3 A6 6 0 0 1 5 3 Z" className="fill-foreground" fillOpacity={0.35} />
      <circle r={1.1} className="fill-foreground stroke-background" strokeWidth={0.3} />
    </g>
  );
}
