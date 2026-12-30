"use client";

import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { t } from "@/messages";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { Badge } from "@/components/ui/badge";
import { Choice as Dropdown } from "@/components/choice";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Slider } from "@/components/ui/slider";
import { clock } from "./format";
import { wholeRooms, type Level } from "./home";

/** One titled part of the side panel. */
export function Section({ title, text, children }: { title: string; text?: string; children: ReactNode }) {
  return (
    <section className="space-y-3 border-b border-border pb-5 last:border-0 last:pb-0">
      <div>
        <h2 className="text-lg">{title}</h2>
        {text && <p className="text-sm text-muted-foreground">{text}</p>}
      </div>
      {children}
    </section>
  );
}

/** One part of a panel, with a line above it. */
export const Group = ({ title, text, estimate, children }: { title: string; text?: string; estimate?: boolean; children: ReactNode }) => (
  <section className="space-y-3 border-t border-border pt-4">
    <div>
      <h3 className="flex flex-wrap items-center gap-2 text-base">
        {title}
        {estimate && <Badge title={t("label.estimateHelp")} className="bg-warning/15 text-warning">{t("label.estimate")}</Badge>}
      </h3>
      {text && <p className="text-sm text-muted-foreground">{text}</p>}
    </div>
    {children}
  </section>
);

/** More tools, closed until a person opens them. Then the panel stays short. */
export const Extras = ({ children }: { children: ReactNode }) => (
  <Accordion multiple className="border-t border-border">{children}</Accordion>
);
export const Extra = ({ title, text, children }: { title: string; text?: string; children: ReactNode }) => (
  <AccordionItem value={title}>
    <AccordionTrigger className="min-h-control items-center text-base font-normal hover:no-underline">{title}</AccordionTrigger>
    <AccordionContent className="h-auto space-y-3 p-1 pb-4">
      {text && <p className="text-sm text-muted-foreground">{text}</p>}
      {children}
    </AccordionContent>
  </AccordionItem>
);

/** Two or three views of one thing, in one pill. */
export function Segments<T extends string>({ label, value, options, onChange }: {
  label: string; value: T | null; options: { value: T; label: string; track?: string }[]; onChange: (value: T) => void;
}) {
  return (
    <div role="group" aria-label={label} className={cn("grid gap-1 rounded-full bg-surface-2 p-1", options.length === 2 ? "grid-cols-2" : "grid-cols-3")}>
      {options.map((o) => (
        <Button key={o.value} variant="ghost" aria-pressed={o.value === value} data-track={o.track} onClick={() => onChange(o.value)}
          className={cn("h-auto min-h-control rounded-full px-2 py-1 leading-tight whitespace-normal text-muted-foreground", o.value === value && "bg-surface-3 text-foreground")}>
          {o.label}
        </Button>
      ))}
    </div>
  );
}

export const Note = ({ children }: { children: ReactNode }) => (
  <p className="text-sm text-muted-foreground">{children}</p>
);

/** Options as pills. One is selected. With `columns` they have equal widths, without it they wrap. */
export function Choice<T extends string>({
  label, value, options, onChange, columns,
}: {
  label: string;
  value: T | null;
  /** `track` is the name of the feature that the Activity page counts (F13). */
  options: { value: T; label: string; track?: string; icon?: ReactNode }[];
  onChange: (value: T) => void;
  columns?: 2 | 3;
}) {
  const wrap = !columns;
  return (
    <div role="group" aria-label={label}
      className={cn("gap-2", wrap ? "flex flex-wrap" : "grid", columns === 2 && "grid-cols-2", columns === 3 && "grid-cols-3")}>
      {options.map((o) => (
        <Button
          key={o.value}
          variant="secondary"
          aria-pressed={o.value === value}
          data-track={o.track}
          onClick={() => onChange(o.value)}
          className={cn("h-auto min-h-control rounded-full px-3 py-1 leading-tight whitespace-normal",
            o.value === value && "bg-accent-muted text-accent")}
        >
          {o.icon}{o.label}
        </Button>
      ))}
    </div>
  );
}

/** A floor of a building can have 50 rooms, so a long list scrolls in its own box. */
export const RoomChoice = ({ level, value, onChange }: { level: Level; value: string; onChange: (roomId: string) => void }) => (
  <div className="-mx-1 -mt-1 max-h-52 overflow-y-auto p-1">
    <Choice label={t("fit.room")} value={level.rooms.find((r) => r.id === value)?.partOf ?? value} onChange={onChange}
      options={wholeRooms(level).map(({ room }) => ({ value: room.id, label: room.name }))} />
  </div>
);

/** The same choice in one line, for a panel that has other tools below it. */
export function RoomSelect({ level, value, onChange }: { level: Level; value: string; onChange: (roomId: string) => void }) {
  const rooms = wholeRooms(level).map(({ room }) => room);
  // Two rooms can have the same name, such as "Attached bath". A number then tells them apart.
  const nameOf = (id: string, name: string) => {
    const same = rooms.filter((r) => r.name === name);
    return same.length > 1 ? `${name} ${same.findIndex((r) => r.id === id) + 1}` : name;
  };
  return (
    <div className="space-y-1.5">
      <Label htmlFor="interior-room">{t("fit.room")}</Label>
      <Dropdown
        id="interior-room"
        value={level.rooms.find((r) => r.id === value)?.partOf ?? value}
        onValue={onChange}
        options={rooms.map((r) => ({ value: r.id, label: nameOf(r.id, r.name) }))}
      />
    </div>
  );
}

/** The time of the day, for the sun in the 3D view. */
export const TimeSlider = ({ minutes, onChange }: { minutes: number; onChange: (minutes: number) => void }) => (
  <div className="space-y-2">
    <div className="flex justify-between text-sm">
      <span>{t("sun.time")}</span>
      <span aria-live="polite" className="font-medium tabular-nums">{clock(minutes)}</span>
    </div>
    <Slider aria-label={t("sun.time")} value={[minutes]} min={0} max={1435} step={5} className="py-2"
      onValueChange={(v) => onChange(Array.isArray(v) ? v[0] : v)} />
  </div>
);

const TONES = {
  good: ["bg-success/15", "text-success"], warning: ["bg-warning/15", "text-warning"],
  bad: ["bg-destructive/15", "text-destructive"], plain: ["bg-surface-2", ""],
} as const;

/** The answer to a check: a large word on a tinted card, with the reason below. */
export function ResultCard({ tone, title, children }: { tone: keyof typeof TONES; title: string; children: ReactNode }) {
  return (
    <div className={cn("space-y-2 rounded-2xl p-4", TONES[tone][0])}>
      <p className={cn("text-xl font-medium", TONES[tone][1])}>{title}</p>
      {children}
    </div>
  );
}
