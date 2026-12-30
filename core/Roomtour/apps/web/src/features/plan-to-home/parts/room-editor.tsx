"use client";

import { useId } from "react";
import { Check, Plus, Trash2 } from "lucide-react";
import type { PlanHome, PlanOpening, PlanRoom } from "@/api";
import { Choice as Dropdown } from "@/components/choice";
import { Button } from "@/components/ui/button";
import { en } from "@/i18n/en";
import { ROOM_TYPES, typeOfName, type RoomType } from "../add-room";
import { boxOf, centreOn, openingsOf, SIDES, type Side } from "../plan-home";
import { LengthInput, ValueInput } from "./value-input";

const t = en.planCheck;

const KINDS: { kind: PlanOpening["kind"]; label: string; width: number }[] = [
  { kind: "door", label: "Door", width: 0.9 },
  { kind: "window", label: "Window", width: 1.2 },
  { kind: "passage", label: "Open passage", width: 1.5 },
];

type Props = {
  home: PlanHome;
  room: PlanRoom;
  disabled: boolean;
  /** Works on the last saved home, so a quick second change keeps the first one. */
  onHome: (edit: (home: PlanHome) => PlanHome) => void;
  onSize: (size: { width?: number; depth?: number }) => void;
};

/** Everything that a person can correct in one room. */
export function RoomEditor({ home, room, disabled, onHome, onSize }: Props) {
  const box = boxOf(room);
  const unit = home.unit;

  // A corrected room needs no warning any more.
  const editRoom = (values: Partial<PlanRoom>) =>
    onHome((last) => ({ ...last, rooms: last.rooms.map((r) => (r.id === room.id ? { ...r, ...values, note: null } : r)) }));

  const editOpening = (id: string, edit: (opening: PlanOpening) => PlanOpening) =>
    onHome((last) => ({ ...last, openings: last.openings.map((o) => (o.id === id ? edit(o) : o)) }));

  function add(kind: PlanOpening["kind"], width: number) {
    onHome((last) => {
      const ids = new Set(last.openings.map((o) => o.id));
      let number = last.openings.length + 1;
      while (ids.has(`${kind}-${number}`)) number += 1;
      const place = centreOn(room, "north", box.width / 2 - width / 2, width);
      return { ...last, openings: [...last.openings, { id: `${kind}-${number}`, kind, ...place, width, main: false, note: null }] };
    });
  }

  return (
    <div className="space-y-5 border-t border-border p-4">
      {room.note && !disabled && (
        <Button variant="secondary" className="h-10" onClick={() => editRoom({})}>
          <Check className="size-4" />
          {t.correct}
        </Button>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <ValueInput
          label="Room name"
          value={room.name}
          disabled={disabled}
          onSave={(name) => {
            if (!name) return "Give the room a name.";
            // The type decides the furniture and the floor in 3D, so "Room 2" to "Bathroom" changes it too.
            editRoom({ name, type: typeOfName(name) ?? room.type });
          }}
        />
        <Choice label={t.type} value={room.type} disabled={disabled} options={ROOM_TYPES} onChange={(type) => editRoom({ type: type as RoomType })} />
        <LengthInput label="Width, left to right" metres={box.width} unit={unit} disabled={disabled} onSave={(width) => onSize({ width })} />
        <LengthInput label="Depth, top to bottom" metres={box.depth} unit={unit} disabled={disabled} onSave={(depth) => onSize({ depth })} />
      </div>

      {room.printedSize && (
        <p className="text-sm text-muted-foreground">
          Printed on the plan: {room.printedSize}. Our size goes to the middle of the walls, so it can differ by some inches.
        </p>
      )}

      <div className="space-y-3">
        <h3 className="text-sm">Doors and windows</h3>
        <ul className="space-y-3">
          {openingsOf(home, room).map(({ opening, side, offset }) => {
            const move = (toSide: Side, toOffset: number, width = opening.width) =>
              editOpening(opening.id, (o) => ({ ...o, width, note: null, ...centreOn(room, toSide, toOffset, width) }));
            return (
              <li key={opening.id} className="grid grid-cols-2 items-end gap-3 rounded-lg bg-surface-2 p-3 2xl:grid-cols-[1fr_1fr_1fr_1fr_auto]">
                <Choice
                  label="Type"
                  value={opening.kind}
                  disabled={disabled}
                  options={KINDS.map(({ kind, label }) => [kind, label])}
                  onChange={(kind) => editOpening(opening.id, (o) => ({ ...o, kind: kind as PlanOpening["kind"], note: null }))}
                />
                <Choice
                  label="Wall"
                  value={side}
                  disabled={disabled}
                  options={SIDES.map(({ side: value, label }) => [value, label])}
                  onChange={(value) => move(value as Side, offset)}
                />
                <LengthInput label="From the corner" metres={offset} min={0} unit={unit} disabled={disabled} onSave={(to) => move(side, to)} />
                <LengthInput label="Width" metres={opening.width} unit={unit} disabled={disabled} onSave={(width) => move(side, offset, width)} />
                <Button
                  variant="ghost"
                  className="h-10 justify-self-start"
                  disabled={disabled}
                  aria-label={`Remove this ${opening.kind}`}
                  onClick={() => onHome((last) => ({ ...last, openings: last.openings.filter((o) => o.id !== opening.id) }))}
                >
                  <Trash2 className="size-4" />
                  <span className="2xl:sr-only">Remove</span>
                </Button>
                {opening.note && <p className="col-span-full text-sm text-warning">{opening.note}</p>}
              </li>
            );
          })}
        </ul>
        <div className="flex flex-wrap gap-2">
          {KINDS.map(({ kind, label, width }) => (
            <Button key={kind} variant="secondary" className="h-10" disabled={disabled} onClick={() => add(kind, width)}>
              <Plus className="size-4" />
              {label}
            </Button>
          ))}
        </div>
      </div>
    </div>
  );
}

export function Choice({ label, value, options, disabled, onChange }: {
  label: string;
  value: string;
  options: (readonly [value: string, label: string])[];
  disabled?: boolean;
  onChange: (value: string) => void;
}) {
  const id = useId();
  return (
    <div className="min-w-0 space-y-1.5">
      <label htmlFor={id} className="block text-xs text-muted-foreground">{label}</label>
      <Dropdown
        id={id}
        value={value}
        disabled={disabled}
        onValue={onChange}
        options={options.map(([option, text]) => ({ value: option, label: text }))}
      />
    </div>
  );
}
