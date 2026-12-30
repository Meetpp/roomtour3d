"use client";

import { useState } from "react";
import { Plus } from "lucide-react";
import type { PlanHome } from "@/api";
import { Button } from "@/components/ui/button";
import { FieldError } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Choice, type ChoiceOption } from "@/components/choice";
import { Label } from "@/components/ui/label";
import { useFormErrors } from "@/hooks/use-form-errors";
import { en } from "@/i18n/en";
import { ROOM_TYPES, typeOfName, withRoom, type RoomType } from "../add-room";
import { parseLength, SIDES, type Side } from "../plan-home";
import { wrongLength } from "./value-input";

const t = en.planCheck;
/** The limits of the API. */
const MOST_ROOMS = 100;
const SHORTEST = 0.6;

type Props = { home: PlanHome; disabled: boolean; onAdd: (home: PlanHome) => Promise<boolean> };

/** "Add a room", for a room that the reading missed. It stands against a wall of a room that we have. */
export function AddRoom({ home, disabled, onAdd }: Props) {
  const { errors, check, clear, reset } = useFormErrors();
  const [open, setOpen] = useState(false);
  const [type, setType] = useState<RoomType>("living");
  const [wrong, setWrong] = useState<{ width?: string; depth?: string; place?: string }>({});
  const full = home.rooms.length >= MOST_ROOMS;

  if (!open) {
    return (
      <div className="border-t border-border p-4">
        <Button variant="secondary" className="h-10" disabled={disabled || full} onClick={() => setOpen(true)}>
          <Plus className="size-4" />
          {t.add}
        </Button>
        {full && <p className="pt-2 text-sm text-muted-foreground">{t.most}</p>}
      </div>
    );
  }

  function close() {
    setOpen(false);
    setWrong({});
    reset();
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setWrong({});
    if (!check(event.currentTarget)) return;
    const values = new FormData(event.currentTarget);
    const text = (name: string) => String(values.get(name) ?? "").trim();
    const size = (name: string) => {
      const metres = parseLength(text(name), home.unit);
      return metres !== null && metres >= SHORTEST ? metres : null;
    };
    const width = size("width"), depth = size("depth");
    if (width === null || depth === null) {
      const help = wrongLength(home.unit);
      return setWrong({ ...(width === null && { width: help }), ...(depth === null && { depth: help }) });
    }
    const next = withRoom(home, { name: text("name"), type, beside: text("beside"), side: text("side") as Side, width, depth });
    if (!next) return setWrong({ place: t.taken });
    if (await onAdd(next)) close();
  }

  const field = (name: "name" | "width" | "depth", label: string, max: number, error?: string) => (
    <div className="min-w-0 space-y-1.5">
      <Label htmlFor={`add-room-${name}`} className="text-xs text-muted-foreground">{label}</Label>
      <Input
        id={`add-room-${name}`} name={name} required maxLength={max} className="h-10" disabled={disabled} autoComplete="off"
        placeholder={name === "name" ? undefined : `3.6 m or 11'10"`}
        aria-invalid={Boolean(error)} aria-describedby={error ? `add-room-${name}-error` : undefined}
        onChange={(event) => name === "name" && setType((now) => typeOfName(event.target.value) ?? now)}
      />
      <FieldError id={`add-room-${name}-error`}>{error}</FieldError>
    </div>
  );
  const list = (name: string, label: string, options: (readonly [string, string])[]) => (
    <div className="min-w-0 space-y-1.5">
      <Label htmlFor={`add-room-${name}`} className="text-xs text-muted-foreground">{label}</Label>
      <FirstChoice id={`add-room-${name}`} name={name} disabled={disabled} options={options.map(([value, label]) => ({ value, label }))} />
    </div>
  );

  return (
    <form
      noValidate onSubmit={submit} onInput={(event) => { clear(event); setWrong({}); }}
      className="space-y-4 border-t border-border p-4"
    >
      <div className="space-y-1">
        <h3 className="text-sm font-medium">{t.addTitle}</h3>
        <p className="text-sm text-muted-foreground">{t.addText}</p>
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {field("name", t.name, 80, errors.name)}
        <div className="min-w-0 space-y-1.5">
          <Label htmlFor="add-room-type" className="text-xs text-muted-foreground">{t.type}</Label>
          <Choice
            id="add-room-type" name="type" value={type} disabled={disabled}
            onValue={(next) => setType(next as RoomType)}
            options={ROOM_TYPES.map(([value, label]) => ({ value, label }))}
          />
        </div>
        {field("width", t.width, 80, errors.width || wrong.width)}
        {field("depth", t.depth, 80, errors.depth || wrong.depth)}
        {list("beside", t.beside, home.rooms.map(({ id, name }) => [id, name]))}
        {list("side", t.side, SIDES.map(({ side, label }) => [side, label]))}
      </div>
      {wrong.place && <p role="alert" className="text-sm text-destructive">{wrong.place}</p>}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant="secondary" className="h-10" disabled={disabled}>
          <Plus className="size-4" />
          {t.add}
        </Button>
        <Button variant="ghost" className="h-10" onClick={close}>{t.cancel}</Button>
      </div>
    </form>
  );
}

/** Starts with the first option. The form reads the value by its name. */
function FirstChoice({ options, ...field }: { id: string; name: string; disabled: boolean; options: ChoiceOption[] }) {
  const [value, setValue] = useState(options[0]?.value ?? "");
  return <Choice {...field} value={value} onValue={setValue} options={options} />;
}
