"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import { t } from "@/messages";
import { Button } from "@/components/ui/button";
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { en } from "@/i18n/en";
import { useFormErrors } from "@/hooks/use-form-errors";
import { ErrorText } from "../auth/parts";
import { errorText } from "../auth/session";
import { differences, typedNumber } from "./billing";

/** One whole number that the Room Tour 3D admin can change. */
export type EditField<Name extends string> = {
  name: Name;
  label: string;
  value: number;
  min: number;
  max: number;
  /** How many units one typed number holds. A price is in cents, but the admin types dollars: 100. */
  scale?: number;
  show: (value: number) => string;
};

/** Two steps, so that a typing mistake does not go live: change the values, then compare old and new. */
export function EditValues<Name extends string>({
  title,
  confirmText,
  conflict = "",
  fields,
  save,
}: {
  title: string;
  confirmText: string;
  /** Why the form starts again, with new values. */
  conflict?: string;
  fields: EditField<Name>[];
  save: (values: Record<Name, number>) => Promise<void>;
}) {
  const old = Object.fromEntries(fields.map((field) => [field.name, field.value])) as Record<Name, number>;
  const [typed, setTyped] = useState<Record<string, string>>(() =>
    Object.fromEntries(fields.map(({ name, value, scale = 1 }) => [name, String(value / scale)])),
  );
  const [next, setNext] = useState<Record<Name, number> | null>(null);
  const [problem, setProblem] = useState(conflict);
  const [saving, setSaving] = useState(false);
  const { errors: formErrors, check, clear } = useFormErrors();
  const [rangeErrors, setRangeErrors] = useState<Record<string, string>>({});
  const errors = { ...rangeErrors, ...formErrors };

  function compare(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    setProblem("");
    if (!check(form)) return;
    const wanted = Object.fromEntries(
      fields.map(({ name, scale = 1 }) => [name, Math.round(typedNumber(typed[name]) * scale)]),
    ) as Record<Name, number>;
    const outside = fields.filter(({ name, min, max }) => wanted[name] < min || wanted[name] > max);
    setRangeErrors(
      Object.fromEntries(
        outside.map(({ name, min, max, scale = 1 }) => [name, en.form.range(String(min / scale), String(max / scale))]),
      ),
    );
    if (outside.length > 0) {
      form.querySelector<HTMLInputElement>(`[name="${outside[0].name}"]`)?.focus();
      return;
    }
    if (differences(old, wanted).length === 0) return setProblem(t("prices.edit.same"));
    setNext(wanted);
  }

  async function confirm() {
    if (!next) return;
    setSaving(true);
    setProblem("");
    try {
      await save(next);
    } catch (cause) {
      setProblem(errorText(cause));
      setSaving(false);
    }
  }

  if (next) {
    const changed = differences(old, next);
    return (
      <>
        <DialogHeader>
          <DialogTitle>{t("prices.confirm.title", { name: title })}</DialogTitle>
          <DialogDescription>{confirmText}</DialogDescription>
        </DialogHeader>
        <Differences
          lines={fields
            .filter(({ name }) => changed.includes(name))
            .map(({ name, label, show }) => ({ label, old: show(old[name]), next: show(next[name]) }))}
        />
        <ErrorText text={problem} />
        <DialogFooter>
          <Button variant="outline" className="h-control rounded-full px-5" disabled={saving} onClick={() => setNext(null)}>
            {t("prices.confirm.back")}
          </Button>
          <Button className="h-control rounded-full px-5" disabled={saving} onClick={confirm}>
            {saving && <Spinner />}
            {t("prices.confirm.save")}
          </Button>
        </DialogFooter>
      </>
    );
  }

  return (
    <form noValidate onSubmit={compare} onInput={clear} className="grid gap-4">
      <DialogHeader>
        <DialogTitle>{t("prices.edit.title", { name: title })}</DialogTitle>
        <DialogDescription>{t("prices.edit.text")}</DialogDescription>
      </DialogHeader>
      {fields.map(({ name, label, scale = 1 }) => (
        <Field key={name} data-invalid={!!errors[name]}>
          <FieldLabel htmlFor={`edit-${name}`}>{label}</FieldLabel>
          <Input
            id={`edit-${name}`}
            name={name}
            // Not type="number": there "4,50" silently becomes 450 in some browsers.
            inputMode={scale === 1 ? "numeric" : "decimal"}
            autoComplete="off"
            required
            pattern={scale === 1 ? "\\s*\\d+\\s*" : "\\s*\\d+([.,]\\d{1,2})?\\s*"}
            data-error={t(scale === 1 ? "prices.edit.whole" : "prices.edit.money")}
            className="h-control"
            value={typed[name]}
            aria-invalid={!!errors[name]}
            aria-describedby={errors[name] ? `edit-${name}-error` : undefined}
            onChange={(event) => {
              setTyped((before) => ({ ...before, [name]: event.target.value }));
              setRangeErrors({});
            }}
          />
          {errors[name] && <FieldError id={`edit-${name}-error`}>{errors[name]}</FieldError>}
        </Field>
      ))}
      <ErrorText text={problem} />
      <DialogFooter>
        <Button type="submit" className="h-control rounded-full px-5">{t("prices.edit.next")}</Button>
      </DialogFooter>
    </form>
  );
}

type DifferenceLine = { label: string; old: string; next: string };

function Differences({ lines }: { lines: DifferenceLine[] }) {
  return (
    <dl className="space-y-1 text-sm">
      {lines.map(({ label, old, next }) => (
        <div key={label} className="flex flex-wrap justify-between gap-x-4">
          <dt className="text-muted-foreground">{label}</dt>
          <dd className="tabular-nums">{t("prices.fromTo", { old, new: next })}</dd>
        </div>
      ))}
    </dl>
  );
}

export function Heading({ id, title, text }: { id: string; title: string; text: ReactNode }) {
  return (
    <div className="space-y-1">
      <h2 id={id} className="text-xl">{title}</h2>
      <p className="text-sm text-muted-foreground">{text}</p>
    </div>
  );
}

/** 2 or more months. */
export const monthsText = (months: number) => t("billing.months.count", { months });

/** The credits of an action, in words. */
export const creditsText = (credits: number) =>
  credits === 0
    ? t("billing.rates.free")
    : t(credits === 1 ? "billing.rates.one" : "billing.rates.credits", { credits: credits.toLocaleString("en-US") });
