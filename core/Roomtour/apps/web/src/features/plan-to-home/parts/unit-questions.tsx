"use client";

import { useRef, useState } from "react";
import { getProjectUnits, saveProjectDetails, type Plan, type PlanHome, type ProjectDetailsIn } from "@/api";
import { Choice } from "@/components/choice";
import { REQUIRED } from "@/components/required";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { useLoad } from "@/features/F19/parts";
import { useFormErrors } from "@/hooks/use-form-errors";
import { en } from "@/i18n/en";
import { cn } from "@/lib/utils";
import { messageOf } from "../use-plan";

const t = en.unitQuestions;
const TYPES = Object.entries(en.units.types) as [ProjectDetailsIn["propertyType"], string][];
/** The person wants no units for this plan now. */
const NONE = "none";
/** The most floors that the API makes units for (apps/api/app/routers/units.py). */
const MAX_FLOORS = 60;
const FIELD = "h-10 rounded-lg";

/**
 * The questions that make the units of a project (F17). We ask them only for a plan in a project,
 * and only until the plan has its units: the server makes them one time.
 */
export function useUnitQuestions(plan: Plan, home: PlanHome) {
  const projectId = plan.canEdit ? plan.projectId : null;
  const { data, error: loadError, reload } = useLoad(async () => ({
    units: projectId ? await getProjectUnits(projectId) : null,
  }));
  const form = useRef<HTMLFormElement>(null);
  const fields = useFormErrors();
  const [answers, setAnswers] = useState({ type: "", perFloor: "", number: "" });
  const [touched, setTouched] = useState(false);
  const [error, setError] = useState<{ title?: string; text: string; floors?: string } | null>(null);
  const [saving, setSaving] = useState(false);

  const level = plan.scope ?? "unit";
  // The floors are in the box above. A message about them goes away when the person corrects them.
  const floorsNow = `${home.floors}/${home.unitFloor}`;
  const shown = error?.floors && error.floors !== floorsNow ? null : error;
  const asks = !!data?.units && data.units.units.every((unit) => unit.planId !== plan.id);
  // The second plan of a project mostly has the type of the first one.
  const type = answers.type || data?.units?.details?.propertyType || "";
  const wants = asks && type !== NONE;

  /** False when an answer is missing. The reason is then on the screen. */
  function check(): boolean {
    setError(null);
    if (!wants) return true;
    if (form.current && !fields.check(form.current)) return false;
    const { floors, unitFloor } = home;
    const text =
      floors === null || (level !== "building" && unitFloor === null)
        ? level === "building" ? t.needsBuilding : t.needsFloors
        : floors > MAX_FLOORS
          ? t.tooManyFloors
          : level !== "building" && (unitFloor ?? 0) >= floors
            ? t.floorTooHigh
            : type === "mixed" && level === "building" && floors < 2
              ? t.mixedFloors
              : "";
    if (!text) return true;
    setError({ text, floors: floorsNow });
    form.current?.scrollIntoView({ block: "center" });
    return false;
  }

  /** Makes the units. True also when there is nothing to make. */
  async function save(): Promise<boolean> {
    if (!wants || !projectId || home.floors === null) return true;
    setSaving(true);
    try {
      const number = answers.number.trim();
      await saveProjectDetails(projectId, {
        planId: plan.id,
        level,
        propertyType: type as ProjectDetailsIn["propertyType"],
        floors: home.floors,
        ...(level !== "building" && { floor: home.unitFloor ?? 0 }),
        ...(level !== "unit" && { unitsPerFloor: Number(answers.perFloor) }),
        ...(level === "unit" && number && { unitNumber: number }),
      });
      return true;
    } catch (cause) {
      // The 3D view is ready now. The next press must try the units again, not skip them.
      setTouched(true);
      setError({ title: t.failed, text: `${messageOf(cause)} ${t.failedText}` });
      form.current?.scrollIntoView({ block: "center" });
      return false;
    } finally {
      setSaving(false);
    }
  }

  return {
    form, fields, answers, type, level, asks, error: shown, touched, check, save,
    loading: !!projectId && !data && !loadError,
    loadError: projectId ? loadError : "",
    reload,
    busy: saving || (!!projectId && !data && !loadError),
    needsFloors: wants,
    set(values: Partial<typeof answers>) {
      setTouched(true);
      setError(null);
      setAnswers((old) => ({ ...old, ...values }));
    },
  };
}

export function UnitQuestions({ units }: { units: ReturnType<typeof useUnitQuestions> }) {
  const { form, fields, answers, type, level, error, set } = units;

  if (units.loading) return <Skeleton className="h-28 w-full rounded-2xl" />;
  if (units.loadError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>{t.loadFailed}</AlertTitle>
        <AlertDescription className="space-y-2">
          <p>{units.loadError}</p>
          <Button variant="outline" className="h-10" onClick={units.reload}>{t.again}</Button>
        </AlertDescription>
      </Alert>
    );
  }
  if (!units.asks) return null;

  return (
    <form
      ref={form}
      noValidate
      aria-labelledby="unit-questions"
      onInput={fields.clear}
      // "Create 3D view" sends the answers. Enter in a field does nothing.
      onSubmit={(event) => event.preventDefault()}
      className="space-y-3 border-t border-border pt-4"
    >
      <div className="space-y-1">
        <h3 id="unit-questions" className="text-sm font-medium">{t.title}</h3>
        <p className="text-sm text-muted-foreground">{t.text}</p>
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field data-invalid={!!fields.errors["unit-type"]} className="gap-1.5">
          <FieldLabel htmlFor="unit-type" className={cn(REQUIRED, "text-xs text-muted-foreground")}>{t.type}</FieldLabel>
          <Choice
            id="unit-type"
            name="unit-type"
            missing={t.typeMissing}
            aria-invalid={!!fields.errors["unit-type"]}
            value={type}
            onValue={(next) => set({ type: next })}
            options={[
              { value: "", label: t.choose, disabled: true },
              ...TYPES.map(([value, label]) => ({ value, label })),
              { value: NONE, label: t.none },
            ]}
          />
          <FieldError>{fields.errors["unit-type"]}</FieldError>
        </Field>
        {type !== NONE && level === "unit" && (
          <Field className="gap-1.5">
            <FieldLabel htmlFor="unit-number" className="text-xs text-muted-foreground">{t.number}</FieldLabel>
            <Input
              id="unit-number"
              className={FIELD}
              maxLength={20}
              value={answers.number}
              onChange={(event) => set({ number: event.target.value })}
            />
          </Field>
        )}
        {type !== NONE && level !== "unit" && (
          <Field data-invalid={!!fields.errors["unit-per-floor"]} className="gap-1.5">
            <FieldLabel htmlFor="unit-per-floor" className={cn(REQUIRED, "text-xs text-muted-foreground")}>{t.perFloor}</FieldLabel>
            <Input
              id="unit-per-floor"
              type="number"
              required
              min={1}
              max={12}
              className={FIELD}
              value={answers.perFloor}
              onChange={(event) => set({ perFloor: event.target.value })}
              aria-invalid={!!fields.errors["unit-per-floor"]}
            />
            <FieldError>{fields.errors["unit-per-floor"]}</FieldError>
          </Field>
        )}
      </div>
      {error && (
        <Alert variant="destructive">
          {error.title && <AlertTitle>{error.title}</AlertTitle>}
          <AlertDescription>{error.text}</AlertDescription>
        </Alert>
      )}
    </form>
  );
}
