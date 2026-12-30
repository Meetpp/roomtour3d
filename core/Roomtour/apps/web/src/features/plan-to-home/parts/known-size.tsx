"use client";

import { useState } from "react";
import { Ruler } from "lucide-react";
import type { PlanHome } from "@/api";
import { Choice } from "@/components/choice";
import { REQUIRED } from "@/components/required";
import { Button } from "@/components/ui/button";
import { FieldError } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Spinner } from "@/components/ui/spinner";
import { useFormErrors } from "@/hooks/use-form-errors";
import { en } from "@/i18n/en";
import { parseLength, wallsOf } from "../plan-home";
import { wrongLength } from "./value-input";

/** The API refuses a shorter wall. */
const MIN_LENGTH = 0.3;

type Props = {
  home: PlanHome;
  /** The room that is open on the screen, so the drawing and the list show the same one. */
  roomId: string | null;
  disabled: boolean;
  saving: boolean;
  onRoom: (id: string | null) => void;
  onSave: (roomId: string, wall: number, metres: number) => Promise<unknown>;
};

/** For a plan that prints no sizes: one real wall length gives all the others. */
export function KnownSize({ home, roomId, disabled, saving, onRoom, onSave }: Props) {
  const { errors, check, clear } = useFormErrors();
  const [picked, setPicked] = useState({ roomId: "", wall: "" });
  const [text, setText] = useState("");
  const [wrong, setWrong] = useState("");
  const [busy, setBusy] = useState(false);

  const room = home.rooms.find(({ id }) => id === roomId);
  const walls = room ? wallsOf(room) : [];
  // A wall belongs to one room. A different room starts with no wall.
  const wall = room && picked.roomId === room.id ? picked.wall : "";
  const lengthError = errors.length || wrong;

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setWrong("");
    if (!check(event.currentTarget) || !room) return;
    const metres = parseLength(text, home.unit);
    if (metres === null || metres < MIN_LENGTH) {
      setWrong(wrongLength(home.unit));
      document.getElementById("known-length")?.focus();
      return;
    }
    setBusy(true);
    await onSave(room.id, Number(wall), metres);
    setBusy(false);
  }

  return (
    <section className="panel space-y-4 p-4">
      <div className="space-y-1">
        <h2 className="text-sm font-medium">Give one wall length</h2>
        <p className="text-sm text-muted-foreground">
          This plan shows no sizes, so our sizes are a guess. Give the real length of one wall. We calculate all other sizes from it.
        </p>
      </div>
      <form noValidate onSubmit={submit} onInput={clear} className="grid grid-cols-1 items-start gap-3 sm:grid-cols-3">
        <div className="min-w-0 space-y-1.5">
          <Label htmlFor="known-room" className={`${REQUIRED} text-xs text-muted-foreground`}>Room</Label>
          <Choice
            id="known-room" name="room" missing={en.form.required("Room")} value={room?.id ?? ""} disabled={disabled}
            aria-invalid={Boolean(errors.room)} aria-describedby={errors.room ? "known-room-error" : undefined}
            onValue={(id) => onRoom(id || null)}
            options={[{ value: "", label: "Select a room" }, ...home.rooms.map(({ id, name }) => ({ value: id, label: name }))]}
          />
          <FieldError id="known-room-error">{errors.room}</FieldError>
        </div>
        <div className="min-w-0 space-y-1.5">
          <Label htmlFor="known-wall" className={`${REQUIRED} text-xs text-muted-foreground`}>Wall</Label>
          <Choice
            id="known-wall" name="wall" missing={en.form.required("Wall")} value={wall} disabled={disabled || !room}
            aria-invalid={Boolean(errors.wall)} aria-describedby={errors.wall ? "known-wall-error" : undefined}
            onValue={(next) => setPicked({ roomId: room?.id ?? "", wall: next })}
            options={[
              { value: "", label: room ? "Select a wall" : "Select a room first" },
              ...walls.map(({ wall: index, label }) => ({ value: String(index), label })),
            ]}
          />
          <FieldError id="known-wall-error">{errors.wall}</FieldError>
          {walls.some(({ label }) => /\d$/.test(label)) && (
            <p className="text-xs text-muted-foreground">Walls with a number count from the left, or from the top.</p>
          )}
        </div>
        <div className="min-w-0 space-y-1.5">
          <Label htmlFor="known-length" className={`${REQUIRED} text-xs text-muted-foreground`}>Real length</Label>
          <Input
            id="known-length" name="length" required maxLength={80} className="h-10" value={text} disabled={disabled}
            placeholder={`3.6 m or 11'10"`} aria-invalid={Boolean(lengthError)}
            aria-describedby={lengthError ? "known-length-error" : undefined}
            onChange={(event) => { setText(event.target.value); setWrong(""); }}
          />
          <FieldError id="known-length-error">{lengthError}</FieldError>
        </div>
        <Button type="submit" variant="secondary" className="h-10 justify-self-start sm:col-span-full" disabled={disabled || saving}>
          {busy ? <Spinner /> : <Ruler className="size-4" />}
          {busy ? "Calculating" : "Calculate all sizes"}
        </Button>
      </form>
    </section>
  );
}
