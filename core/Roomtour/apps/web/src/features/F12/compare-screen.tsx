"use client";

import { useId, useState, type FormEvent } from "react";
import { GitCompareArrows } from "lucide-react";
import { getMyUnits, keepLink } from "@/api";
import { Choice } from "@/components/choice";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { FieldError } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Spinner } from "@/components/ui/spinner";
import { toast } from "@/components/ui/toast";
import { errorText } from "@/features/auth/session";
import { LoadError, Page, PILL, Rows, SampleBadge, useLoad } from "@/features/F19/parts";
import { useFormErrors } from "@/hooks/use-form-errors";
import { en } from "@/i18n/en";
import { CompareBuilder, unitCount } from "./compare-builder";
import { keyOfLink } from "./pair";

const t = en.compare;

/** The page "Compare" of a buyer: the units behind all links that they opened, one builder at a time. */
export function CompareScreen() {
  const { data, setData, error, reload } = useLoad(getMyUnits);
  const [chosen, setChosen] = useState("");
  const builderId = useId();
  // The first building tells the builders apart: two builders can have the same name.
  async function add(key: string): Promise<boolean> {
    await keepLink(key);
    const now = await getMyUnits();
    setData(now);
    // The new link comes first, so its building has it as its key.
    const its = now.find(({ buildings }) => buildings.some(({ link }) => link === key));
    if (its) setChosen(its.buildings[0].id);
    return !!its;
  }

  const builder = data?.find(({ buildings }) => buildings[0].id === chosen) ?? data?.at(0);

  return (
    <Page icon={GitCompareArrows} title={t.title} text={t.pageText}>
      {error ? (
        <LoadError text={error} retry={reload} />
      ) : !data ? (
        <Rows count={3} className="h-40" />
      ) : !builder ? (
        <Empty className="panel py-16">
          <EmptyHeader>
            <EmptyMedia variant="icon"><GitCompareArrows /></EmptyMedia>
            <EmptyTitle>{t.pageEmptyTitle}</EmptyTitle>
            <EmptyDescription>{t.pageEmptyText}</EmptyDescription>
          </EmptyHeader>
          <EmptyContent><AddLink primary onAdd={add} /></EmptyContent>
        </Empty>
      ) : (
        <>
          <div className="flex flex-wrap items-end gap-3">
            {data.length > 1 && (
              <div className="min-w-0 space-y-2 max-sm:w-full sm:w-72">
                <Label htmlFor={builderId}>{t.builder}</Label>
                <Choice
                  id={builderId}
                  value={builder.buildings[0].id}
                  onValue={setChosen}
                  options={data.map(({ name, buildings }) => ({ value: buildings[0].id, label: name ?? t.alone(buildings[0].name) }))}
                />
              </div>
            )}
            {data.length === 1 && builder.name && <p className="text-lg font-medium">{builder.name}</p>}
            {builder.buildings.some((one) => one.is_sample) && <SampleBadge />}
          </div>
          {unitCount(builder) > 1 ? (
            <CompareBuilder key={builder.buildings[0].id} builder={builder} />
          ) : (
            <Empty className="border border-border">
              <EmptyHeader>
                <EmptyMedia variant="icon"><GitCompareArrows /></EmptyMedia>
                <EmptyTitle>{builder.buildings[0].name}</EmptyTitle>
                <EmptyDescription>{t.oneUnit}</EmptyDescription>
              </EmptyHeader>
            </Empty>
          )}
          <section className="border-t border-border pt-6">
            <AddLink onAdd={add} />
          </section>
        </>
      )}
    </Page>
  );
}

/** `onAdd` says if the link brought a building that the buyer can compare. */
function AddLink({ primary = false, onAdd }: { primary?: boolean; onAdd: (key: string) => Promise<boolean> }) {
  const id = useId();
  const { errors, check, clear } = useFormErrors();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");

  async function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    setProblem("");
    if (!check(form)) return;
    const key = keyOfLink(String(new FormData(form).get("link")));
    if (!key) return setProblem(t.linkWrong);
    setBusy(true);
    try {
      if (await onAdd(key)) {
        toast.add({ type: "success", title: t.linkAdded });
        form.reset();
      } else setProblem(t.linkNoUnits);
    } catch (cause) {
      setProblem(errorText(cause));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form noValidate onSubmit={add} onInput={(event) => { clear(event); setProblem(""); }} className="w-full max-w-lg space-y-3 text-left">
      <div className="space-y-2">
        <Label htmlFor={id}>{t.linkLabel}</Label>
        <Input id={id} name="link" type="text" inputMode="url" autoComplete="off" required maxLength={1000} data-missing={t.linkMissing}
          placeholder={t.linkExample} className="h-control" aria-invalid={!!errors.link} aria-describedby={errors.link ? `${id}-error` : undefined} />
        {errors.link && <FieldError id={`${id}-error`}>{errors.link}</FieldError>}
      </div>
      {problem && <Alert variant="destructive"><AlertDescription>{problem}</AlertDescription></Alert>}
      <Button type="submit" variant={primary ? "default" : "secondary"} className={PILL} disabled={busy}>
        {busy && <Spinner />}
        {t.addLink}
      </Button>
    </form>
  );
}
