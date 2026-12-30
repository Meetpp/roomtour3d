"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import { changeUnit, setUnitPrice, type ProjectUnits, type Unit } from "@/api";
import { SearchChoice } from "@/components/choice";
import { REQUIRED } from "@/components/required";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { useCurrencies, useSettings } from "@/features/architect-panel/settings";
import { errorText } from "@/features/auth/session";
import { useFormErrors } from "@/hooks/use-form-errors";
import { en } from "@/i18n/en";

const t = en.projects;
const u = en.units;
/** The same limit as the floors in "Add a plan". */
const MAX_FLOORS = 60;

type Saved = { onClose: () => void; onSaved: (units: ProjectUnits) => void };

/** The frame of both forms: the title, the error of the whole form, Cancel and Save. */
function UnitForm({
  title,
  text,
  read,
  extra,
  onClose,
  onSaved,
  children,
}: Saved & {
  title: string;
  text?: string;
  /** Sends the checked form. */
  read: (data: FormData) => Promise<ProjectUnits>;
  /** A second way to save, for example "Remove the price". */
  extra?: { label: string; send: () => Promise<ProjectUnits> };
  children: (errors: Record<string, string>) => ReactNode;
}) {
  const fields = useFormErrors();
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  async function save(call: () => Promise<ProjectUnits>) {
    setError("");
    setSaving(true);
    try {
      onSaved(await call());
      onClose();
    } catch (cause) {
      setError(errorText(cause));
      setSaving(false);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    if (!fields.check(form)) return;
    const data = new FormData(form);
    save(() => read(data));
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !saving && onClose()}>
      <DialogContent className="rounded-2xl p-6 sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {text && <DialogDescription>{text}</DialogDescription>}
        </DialogHeader>
        <form noValidate onSubmit={submit} onInput={fields.clear} className="space-y-5">
          <FieldGroup className="gap-4">{children(fields.errors)}</FieldGroup>
          {extra && (
            <Button
              type="button"
              variant="outline"
              className="h-10 rounded-full px-5"
              disabled={saving}
              onClick={() => save(extra.send)}
            >
              {extra.label}
            </Button>
          )}
          {error && (
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}
          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" className="h-10 rounded-full px-5" disabled={saving} onClick={onClose}>
              {t.cancel}
            </Button>
            <Button type="submit" className="h-10 rounded-full px-5" disabled={saving}>
              {saving && <Spinner />}
              {saving ? t.saving : t.save}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function NumberField({
  name,
  label,
  error,
  ...props
}: { name: string; label: string; error?: string } & React.ComponentProps<typeof Input>) {
  return (
    <Field data-invalid={!!error}>
      <FieldLabel htmlFor={`unit-${name}`} className={REQUIRED}>{label}</FieldLabel>
      <Input id={`unit-${name}`} name={name} required aria-invalid={!!error} className="h-10" {...props} />
      <FieldError>{error}</FieldError>
    </Field>
  );
}

/** The number and the floor of one unit. */
export function UnitDialog({
  projectId,
  unit,
  floors,
  ...saved
}: Saved & { projectId: string; unit: Unit; floors?: number }) {
  return (
    <UnitForm
      title={u.changeTitle(unit.number)}
      read={(data) =>
        changeUnit(projectId, unit.id, String(data.get("number")).trim(), Number(data.get("floor")))
      }
      {...saved}
    >
      {(errors) => (
        <>
          <NumberField name="number" label={u.number} error={errors.number} maxLength={20} defaultValue={unit.number} />
          <NumberField
            name="floor"
            label={u.floorField}
            error={errors.floor}
            type="number"
            min={0}
            max={(floors ?? MAX_FLOORS) - 1}
            defaultValue={unit.floor}
          />
        </>
      )}
    </UnitForm>
  );
}

/** The price of one unit, or one price for all of them. */
export function PriceDialog({
  projectId,
  unit,
  units,
  ...saved
}: Saved & {
  projectId: string;
  /** Empty: all units. */
  unit?: Unit;
  units: Unit[];
}) {
  const currencies = useCurrencies();
  const mine = useSettings().currency;
  const used = unit?.currency ?? units.find((one) => one.currency)?.currency;
  const [currency, setCurrency] = useState(used || mine || currencies[0][0]);
  const hasPrice = unit ? unit.price !== null : units.some((one) => one.price !== null);
  const id = unit?.id ?? null;
  // A saved currency can be missing from the list. It must not change by itself.
  const choices = currencies.some(([code]) => code === currency)
    ? currencies
    : [[currency, currency], ...currencies];

  return (
    <UnitForm
      title={unit ? u.priceTitle(unit.number) : u.priceAllTitle}
      text={unit ? undefined : u.priceAllText(units.length)}
      read={(data) => setUnitPrice(projectId, id, Number(data.get("price")), currency)}
      extra={
        hasPrice
          ? {
              label: unit ? u.removePrice : u.removeAllPrices,
              send: () => setUnitPrice(projectId, id, null, currency),
            }
          : undefined
      }
      {...saved}
    >
      {(errors) => (
        <>
          <NumberField
            name="price"
            label={u.price}
            error={errors.price}
            type="number"
            inputMode="decimal"
            step="0.01"
            min={1}
            max={100_000_000_000}
            defaultValue={unit?.price ?? ""}
          />
          <Field>
            <FieldLabel htmlFor="unit-currency" className={REQUIRED}>{u.currency}</FieldLabel>
            <SearchChoice
              id="unit-currency"
              value={currency}
              onValue={setCurrency}
              options={choices.map(([code, name]) => ({ value: code, label: code === name ? code : `${code}, ${name}` }))}
            />
          </Field>
        </>
      )}
    </UnitForm>
  );
}
