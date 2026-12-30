"use client";

import { useState } from "react";
import { Box, ListChecks, Upload } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { en } from "@/i18n/en";
import { cn } from "@/lib/utils";
import { HomeArt, KIND, ROOMS, type RoomId } from "./home-art";

const t = en.auth.showcase;

/** How a plan becomes a home, in the order a person does it. */
const STEP_ICONS = [Upload, ListChecks, Box];

/** The picture beside the form: a plan that rises into a home, and lifts the room you point at. */
export function Showcase() {
  const [active, setActive] = useState<RoomId>("living");
  const room = ROOMS.find((item) => item.id === active)!;

  return (
    <aside className="blueprint flex min-w-0 lg:sticky lg:top-4 lg:min-h-[calc(100dvh-2rem)] lg:self-start flex-col justify-between gap-4 rounded-3xl border border-border bg-surface-1 p-6 shadow-raised sm:p-8">
      <div className="space-y-3">
        <Badge variant="outline" className="rounded-full">{t.sample}</Badge>
        <h2 className="max-w-md text-3xl font-medium tracking-tight text-balance">{t.title}</h2>
        <p className="max-w-md text-sm text-muted-foreground">{t.text}</p>
      </div>

      <HomeArt active={active} onActive={setActive} />

      <div className="space-y-4">
        <div role="group" aria-label={t.rooms} className="flex flex-wrap justify-center gap-2">
          {ROOMS.map(({ id, kind }) => (
            <Button
              key={id}
              variant="ghost"
              aria-pressed={active === id}
              onClick={() => setActive(id)}
              onPointerEnter={() => setActive(id)}
              className={cn("h-10 rounded-full px-4", active === id ? KIND[kind].chip : "bg-surface-2")}
            >
              {t.names[id]}
            </Button>
          ))}
        </div>
        <p aria-live="polite" className="text-center text-sm text-muted-foreground">
          {t.size(t.names[room.id], t.kinds[room.kind], room.w, room.d)}
        </p>
      </div>

      <div className="space-y-3">
        <ol className="grid gap-2 sm:grid-cols-3">
          {t.steps.map(({ title, text }, index) => {
            const Icon = STEP_ICONS[index];
            return (
              <li key={title} className="space-y-2 rounded-2xl bg-surface-2 p-4">
                <Icon aria-hidden className="size-5 text-muted-foreground" />
                <p className="text-sm font-medium">{`${index + 1}. ${title}`}</p>
                <p className="text-xs text-muted-foreground">{text}</p>
              </li>
            );
          })}
        </ol>
        <p className="text-center text-xs text-muted-foreground">{t.audience}</p>
      </div>
    </aside>
  );
}
