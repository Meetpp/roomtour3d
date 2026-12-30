"use client";

import { useId, useState } from "react";
import type { LengthUnit } from "@/api";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { lengthText, parseLength } from "../plan-home";

type Props = {
  label: string;
  value: string;
  disabled?: boolean;
  placeholder?: string;
  inputMode?: "text" | "numeric";
  /** Returns a text if the value is wrong. Then nothing is saved. */
  onSave: (text: string) => string | void;
};

/** Saves when the person leaves the field or presses Enter, not at each letter. */
export function ValueInput(props: Props) {
  // A new value from the server starts the field again.
  return <Field key={props.value} {...props} />;
}

function Field({ label, value, disabled, placeholder, inputMode, onSave }: Props) {
  const id = useId();
  const [text, setText] = useState(value);
  const [wrong, setWrong] = useState("");

  function save() {
    if (text.trim() === value) return setWrong("");
    setWrong(onSave(text.trim()) ?? "");
  }

  return (
    <div className="min-w-0 space-y-1.5">
      <Label htmlFor={id} className="text-xs text-muted-foreground">{label}</Label>
      <Input
        id={id}
        className="h-10"
        value={text}
        disabled={disabled}
        placeholder={placeholder}
        inputMode={inputMode}
        maxLength={80}
        aria-invalid={Boolean(wrong)}
        aria-describedby={wrong ? `${id}-wrong` : undefined}
        onChange={(event) => setText(event.target.value)}
        onBlur={save}
        onKeyDown={(event) => {
          if (event.key === "Enter") event.currentTarget.blur();
        }}
      />
      {wrong && <p id={`${id}-wrong`} className="text-sm text-destructive">{wrong}</p>}
    </div>
  );
}

export const wrongLength = (unit: LengthUnit) => `Write a length, for example ${lengthText(3.6, unit)}.`;

export function LengthInput({ metres, unit, min = 0.3, onSave, ...rest }: {
  label: string;
  metres: number;
  unit: LengthUnit;
  min?: number;
  disabled?: boolean;
  onSave: (metres: number) => void;
}) {
  return (
    <ValueInput
      {...rest}
      value={lengthText(metres, unit)}
      onSave={(text) => {
        const next = min === 0 && /^0+\D*0*\D*$/.test(text) ? 0 : parseLength(text, unit);
        if (next === null || next < min) return wrongLength(unit);
        onSave(next);
      }}
    />
  );
}
