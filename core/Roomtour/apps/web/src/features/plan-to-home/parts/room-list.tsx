"use client";

import { useEffect, useRef, useState } from "react";
import { AlertTriangle, ChevronDown, Pencil, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { PlanHome } from "@/api";
import { cn } from "@/lib/utils";
import { en } from "@/i18n/en";
import { boxOf, lengthText } from "../plan-home";

type Room = PlanHome["rooms"][number];

const t = en.planCheck;

/** Plans that we read before have the old text. */
const noteText = (note: string) => (note.startsWith("The name or the shape was hard to read") ? t.unclear : note);

/** From this many rooms on, the list gets a search and a filter. */
const MANY = 8;

/**
 * The rooms of a home. The list scrolls inside its own box, so a whole floor with a hundred rooms
 * does not push the rest of the page far away.
 */
export function RoomList({ rooms, unit, selected, onSelect, editor, canEdit, children }: {
  rooms: Room[];
  unit: PlanHome["unit"];
  selected: string | null;
  onSelect: (id: string | null) => void;
  editor: (room: Room) => React.ReactNode;
  canEdit: boolean;
  /** Below the list: "Add a room". */
  children?: React.ReactNode;
}) {
  const [query, setQuery] = useState("");
  const [onlyLook, setOnlyLook] = useState(false);
  const list = useRef<HTMLUListElement>(null);
  const many = rooms.length > MANY;
  const look = rooms.filter((room) => room.note).length;
  const total = rooms.reduce((sum, room) => sum + boxOf(room).width * boxOf(room).depth, 0);
  const text = query.trim().toLowerCase();
  // The open room always stays, also when the filter would hide it.
  const shown = rooms.filter(
    (room) => room.id === selected || ((!onlyLook || room.note) && room.name.toLowerCase().includes(text))
  );

  // A room selected on the plan comes into view in the list. Only the list scrolls, not the page.
  useEffect(() => {
    const box = list.current;
    const row = box?.querySelector<HTMLElement>('[aria-expanded="true"]');
    if (!box || !row) return;
    const offset = row.getBoundingClientRect().top - box.getBoundingClientRect().top;
    if (offset < 0 || offset > box.clientHeight - row.offsetHeight) box.scrollTop += offset;
  }, [selected]);

  return (
    <section className="panel min-w-0 overflow-hidden">
      <header className="space-y-3 border-b border-border px-4 py-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-medium">Rooms</h2>
          <span className="text-xs text-muted-foreground">{rooms.length} rooms, {total.toFixed(1)} m² in total</span>
        </div>
        {many && (
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-40 flex-1">
              <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                type="search"
                name="room-search"
                aria-label="Find a room by its name"
                placeholder="Find a room"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                className="h-10 rounded-full pl-9"
              />
            </div>
            {look > 0 && (
              <Button
                variant="ghost"
                aria-pressed={onlyLook}
                onClick={() => setOnlyLook(!onlyLook)}
                className={cn("h-10 rounded-full px-4", onlyLook ? "bg-warning/15 text-warning" : "bg-surface-2")}
              >
                To look at ({look})
              </Button>
            )}
          </div>
        )}
      </header>
      <ul ref={list} className="max-h-128 divide-y divide-border overflow-y-auto overscroll-contain">
        {shown.map((room) => {
          const open = selected === room.id;
          const box = boxOf(room);
          return (
            <li key={room.id}>
              <button
                type="button"
                aria-expanded={open}
                onClick={() => onSelect(open ? null : room.id)}
                className={cn(
                  "flex min-h-12 w-full items-center gap-3 px-4 py-2 text-left hover:bg-surface-hover",
                  "transition-colors duration-(--duration-fast) ease-(--ease-standard)",
                  "focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset",
                  open && "bg-surface-2"
                )}
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{room.name}</span>
                  {/* In a long list the same note on every row is noise, so only the open room shows it. */}
                  {room.note && (open || !many) && <span className="block text-sm text-warning">{noteText(room.note)}</span>}
                </span>
                {room.note && <AlertTriangle role="img" aria-label={t.toCheck} className="size-4 shrink-0 text-warning" />}
                <span className="shrink-0 font-mono text-xs text-muted-foreground">
                  {lengthText(box.width, unit)} × {lengthText(box.depth, unit)}
                </span>
                {canEdit && (
                  <span className="flex shrink-0 items-center gap-1.5 text-sm text-accent">
                    <Pencil aria-hidden className="size-3.5" />
                    {t.edit}
                  </span>
                )}
                <ChevronDown
                  aria-hidden
                  className={cn(
                    "size-4 shrink-0 text-muted-foreground transition-transform duration-(--duration-fast) ease-(--ease-standard)",
                    open && "rotate-180"
                  )}
                />
              </button>
              {open && editor(room)}
            </li>
          );
        })}
      </ul>
      {shown.length === 0 && <p className="p-4 text-sm text-muted-foreground">{rooms.length === 0 ? "We found no rooms on this plan." : "No room matches. Change the search or the filter."}</p>}
      {children}
    </section>
  );
}
