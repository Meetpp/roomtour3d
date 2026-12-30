"use client";

import { useEffect, useState } from "react";
import { BrickWall, DoorOpen, LayoutGrid, Sofa } from "lucide-react";
import { cn } from "@/lib/utils";

/** What the reader looks for. The API reports no progress, so these take turns and none is marked done. */
const STAGES = [
  { id: "rooms", label: "Rooms", icon: LayoutGrid, title: "Finding the rooms", tip: "Next you can rename any room." },
  { id: "walls", label: "Walls", icon: BrickWall, title: "Tracing the walls", tip: "One real wall length can set every size." },
  { id: "openings", label: "Doors and windows", icon: DoorOpen, title: "Spotting doors and windows", tip: "Windows decide where the sunlight falls." },
  { id: "furniture", label: "Furniture", icon: Sofa, title: "Looking for the furniture", tip: "Soon you can walk through this home." },
] as const;

const STAGE_MS = 3500;

/** The wait while a plan is read: a light passes over a drawing, and the step in focus lights up. */
export function ReadingState() {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const started = Date.now();
    const timer = setInterval(() => setSeconds(Math.floor((Date.now() - started) / 1000)), 1000);
    return () => clearInterval(timer);
  }, []);

  const stage = STAGES[Math.floor((seconds * 1000) / STAGE_MS) % STAGES.length];
  const lit = (id: (typeof STAGES)[number]["id"], rest = "stroke-border-strong") =>
    cn("transition-[opacity] duration-(--duration-slow) ease-(--ease-standard)", stage.id === id ? "stroke-accent opacity-100" : cn(rest, "opacity-60"));

  return (
    <div className="panel blueprint flex min-h-80 flex-col items-center justify-center gap-6 p-6 text-center sm:p-10">
      {/* A made-up plan. It is a picture of the work, not the plan of the user. */}
      <svg viewBox="0 0 240 160" aria-hidden className="w-full max-w-sm fill-none" strokeLinecap="round" strokeLinejoin="round">
        <g className={cn("transition-[opacity] duration-(--duration-slow)", stage.id === "rooms" ? "opacity-100" : "opacity-0")}>
          <path d="M20 20h110v70H20z" className="fill-accent/20" />
          <path d="M130 20h90v70h-90z" className="fill-accent-2/20" />
          <path d="M20 90h110v50H20zM130 90h90v50h-90z" className="fill-accent-3/20" />
        </g>
        <path d="M20 20h200v120H20zM130 20v120M20 90h200" strokeWidth={4} className={lit("walls", "stroke-muted-foreground")} />
        <g strokeWidth={2} className={lit("openings")}>
          {/* Doors, with their swing. Then windows. */}
          <path d="M60 90v-22a22 22 0 0 1 22 22M130 40h22a22 22 0 0 1-22 22M170 90v22a22 22 0 0 1-22-22" />
          <path d="M50 16h40M50 24h40M160 16h36M160 24h36M224 105v24M216 105v24" />
        </g>
        <g strokeWidth={1.5} className={lit("furniture")}>
          <path d="M28 30h16v44H28zM60 40h24v24H60zM168 30h42v34h-42zM174 34h12v10h-12zM192 34h12v10h-12z" />
          <path d="M28 120h70v12H28zM186 104h22v28h-22z" />
          <circle cx="197" cy="116" r="7" />
        </g>
        {/* The light that passes over the plan. */}
        <g className="animate-[var(--animate-scan)]">
          <path d="M8 14h224v12H8z" className="fill-accent/15" />
          <path d="M8 26h224" strokeWidth={2} className="stroke-accent" />
        </g>
      </svg>

      <div key={stage.id} className="animate-[var(--animate-rise)] space-y-1">
        <p className="text-xl font-medium">{stage.title}</p>
        <p className="text-sm text-muted-foreground">{stage.tip}</p>
      </div>

      <ul className="flex flex-wrap justify-center gap-2">
        {STAGES.map(({ id, label, icon: Icon }) => (
          <li
            key={id}
            aria-current={stage.id === id ? "step" : undefined}
            className={cn(
              "flex h-10 items-center gap-2 rounded-full px-4 text-sm transition-colors duration-(--duration-base) ease-(--ease-standard)",
              stage.id === id ? "bg-accent-muted text-accent" : "bg-surface-2 text-muted-foreground"
            )}
          >
            <Icon aria-hidden className={cn("size-4", stage.id === id && "animate-pulse")} />
            {label}
          </li>
        ))}
      </ul>

      <p className="text-xs text-muted-foreground">
        <span role="status">Reading your plan.</span> A drawing by hand or a file with many pages can take one to three minutes.{" "}
        <span className="tabular-nums">
          {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}
        </span>
      </p>
    </div>
  );
}
