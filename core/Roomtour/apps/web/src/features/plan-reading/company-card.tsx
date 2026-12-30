"use client";

import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { CircleAlert, CircleCheck } from "lucide-react";
import { getCompanyModels, removeCompanyKey, saveCompanyKey, testCompanyModel, type KeySlot, type ModelList, type PlanReading, type ReadingCompany } from "@/api";
import {
  AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Combobox, ComboboxContent, ComboboxEmpty, ComboboxInput, ComboboxItem, ComboboxList, ComboboxTrigger } from "@/components/ui/combobox";
import { FieldError } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { useFormErrors } from "@/hooks/use-form-errors";
import { errorText } from "../auth/session";
import { isTested, type Draft } from "./draft";
import { text } from "./text";

type CompanyDraft = Draft["companies"][string];
type Model = ModelList["models"][number];

const PILL = "h-control rounded-full px-4";
const FIELD = "h-control rounded-lg";
const moment = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

type Props = {
  company: ReadingCompany;
  saved: PlanReading;
  draft: CompanyDraft;
  /** Selected in "AI to use". */
  inUse: boolean;
  onDraft: (change: Partial<CompanyDraft>) => void;
  /** The API answered with the new state of the page. */
  onSaved: (next: PlanReading) => void;
  onRemoved: (next: PlanReading) => void;
};

/** One company: its key, its model and its name in the list. */
export function CompanyCard({ company, saved, draft, inUse, onDraft, onSaved, onRemoved }: Props) {
  const { id, name, maker } = company;
  // A new key can have different models, so the list loads again.
  const [keyNumber, setKeyNumber] = useState(0);

  return (
    <section aria-labelledby={`${id}-name`} className="panel flex min-w-0 flex-col gap-5 p-5">
      <div className="space-y-1">
        <div className="flex items-center justify-between gap-3">
          <h3 id={`${id}-name`} className="min-w-0 truncate text-base">
            {name}
            {maker !== name && <span className="text-muted-foreground"> · {maker}</span>}
          </h3>
          <Label className="h-control shrink-0 gap-2 text-muted-foreground">
            {text.show}
            <Switch
              aria-label={text.showName(name)}
              checked={draft.shown}
              disabled={inUse}
              onCheckedChange={(shown) => onDraft({ shown })}
            />
          </Label>
        </div>
        {inUse && <p className="text-xs text-muted-foreground">{text.showInUse}</p>}
      </div>

      <KeyField
        slot="key"
        company={company}
        canSave={saved.canSaveKeys}
        inUse={inUse}
        onSaved={(next) => {
          setKeyNumber((n) => n + 1);
          onSaved(next);
        }}
        onRemoved={onRemoved}
      />
      {company.hasKey && (
        <KeyField slot="spare-key" company={company} canSave={saved.canSaveKeys} inUse={inUse} onSaved={onSaved} onRemoved={onSaved} />
      )}

      {company.hasKey ? (
        <ModelField key={keyNumber} company={company} saved={saved} draft={draft} onDraft={onDraft} onSaved={onSaved} />
      ) : (
        <div className="space-y-2">
          <p className="text-sm font-medium">{text.model}</p>
          <p className="text-sm text-muted-foreground">{text.modelNoKey}</p>
        </div>
      )}

      <div className="space-y-2">
        <Label htmlFor={`${id}-label`}>{text.label}</Label>
        <Input
          id={`${id}-label`}
          className={FIELD}
          maxLength={60}
          value={draft.label}
          onChange={(event) => onDraft({ label: event.target.value })}
          aria-describedby={`${id}-label-help`}
        />
        <p id={`${id}-label-help`} className="text-xs text-muted-foreground">{text.labelHelp}</p>
      </div>

      <LastFailure company={company} />
    </section>
  );
}

function LastFailure({ company: { lastError, lastErrorAt, lastOkAt } }: { company: ReadingCompany }) {
  const isNow = !!lastErrorAt && (!lastOkAt || Date.parse(lastErrorAt) > Date.parse(lastOkAt));
  return (
    <p className={`mt-auto text-sm ${isNow ? "text-warning" : "text-muted-foreground"}`}>
      {text.lastFailure}: {lastError && lastErrorAt ? `${lastError}, ${moment.format(new Date(lastErrorAt))}` : text.lastFailureNone}
    </p>
  );
}

// --- The key. It goes to the API and never comes back ---

function KeyField({ slot, company, canSave, inUse, onSaved, onRemoved }: {
  slot: KeySlot;
  company: ReadingCompany;
  canSave: boolean;
  inUse: boolean;
  onSaved: (next: PlanReading) => void;
  onRemoved: (next: PlanReading) => void;
}) {
  const { id, name, hasSpareKey } = company;
  const isSpare = slot === "spare-key";
  const hasKey = isSpare ? hasSpareKey : company.hasKey;
  const label = isSpare ? text.spareKey : text.key;
  const [replacing, setReplacing] = useState(false);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const { errors, check, clear } = useFormErrors();
  const field = `${id}-${slot}`;

  async function run(action: () => Promise<PlanReading>, done: (next: PlanReading) => void) {
    setBusy(true);
    setProblem("");
    try {
      done(await action());
      setReplacing(false);
    } catch (cause) {
      setProblem(errorText(cause));
    } finally {
      setBusy(false);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    if (!check(form)) return;
    const key = String(new FormData(form).get(field)).trim();
    form.reset(); // The page keeps no key, also when the company refuses it.
    run(() => saveCompanyKey(id, slot, key), onSaved);
  }

  const error = errors[field] || problem;
  return (
    <div className="space-y-2">
      {hasKey && !replacing ? (
        <>
          <p className="text-sm font-medium">{label}</p>
          <div className="flex flex-wrap items-center gap-2">
            <span className="mr-auto inline-flex items-center gap-2 text-sm"><CircleCheck className="size-4 text-success" />{text.keySaved}</span>
            <Button variant="secondary" className={PILL} disabled={busy} onClick={() => setReplacing(true)}>{text.keyReplace}</Button>
            <Button variant="ghost" className={PILL} disabled={busy} onClick={() => setAsking(true)}>{text.keyRemove}</Button>
          </div>
        </>
      ) : (
        <form noValidate onSubmit={submit} onInput={(event) => { clear(event); setProblem(""); }} className="space-y-2">
          <Label htmlFor={field}>{label}</Label>
          {isSpare && <p id={`${field}-help`} className="text-xs text-muted-foreground">{text.spareHelp}</p>}
          {!isSpare && company.keyLost && <p className="text-sm text-warning">{text.keyLost}</p>}
          <Input
            id={field}
            name={field}
            type="password"
            autoComplete="off"
            required
            pattern="\s*[!-~]{10,400}\s*"
            data-error={text.keyError}
            disabled={!canSave || busy}
            className={FIELD}
            aria-invalid={!!error}
            aria-describedby={error ? `${field}-error` : isSpare ? `${field}-help` : undefined}
          />
          <div className="flex flex-wrap gap-2">
            <Button type="submit" variant="secondary" className={PILL} disabled={!canSave || busy}>
              {busy && <Spinner />}
              {busy ? text.keyChecking : text.keyCheck}
            </Button>
            {replacing && <Button variant="ghost" className={PILL} disabled={busy} onClick={() => { setReplacing(false); setProblem(""); }}>{text.cancel}</Button>}
          </div>
        </form>
      )}
      {error && <FieldError id={`${field}-error`}>{error}</FieldError>}

      <AlertDialog open={asking} onOpenChange={setAsking}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{isSpare ? text.removeSpareTitle(name) : text.removeTitle(name)}</AlertDialogTitle>
            <AlertDialogDescription>
              {isSpare ? text.removeSpareText : <>{inUse && `${text.removeInUse} `}{hasSpareKey ? text.removeMoves : text.removeText}</>}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className={PILL}>{text.cancel}</AlertDialogCancel>
            <Button variant="destructive" className={PILL} onClick={() => { setAsking(false); run(() => removeCompanyKey(id, slot), onRemoved); }}>
              {text.keyRemove}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

// --- The model, from the live list of the company ---

function ModelField({ company, saved, draft, onDraft, onSaved }: Pick<Props, "company" | "saved" | "draft" | "onDraft" | "onSaved">) {
  const { id, name } = company;
  const [list, setList] = useState<ModelList | null>(null);
  const [listProblem, setListProblem] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [typing, setTyping] = useState(false);
  const [testing, setTesting] = useState("");
  const [failed, setFailed] = useState<{ model: string; reason: string } | null>(null);
  const { errors, check, clear } = useFormErrors();
  const field = `${id}-model`;

  useEffect(() => {
    let current = true;
    getCompanyModels(id).then(
      (next) => current && setList(next),
      (cause) => current && setListProblem(errorText(cause)),
    );
    return () => {
      current = false;
    };
  }, [id, attempt]);

  async function test(model: string) {
    setTesting(model);
    setFailed(null);
    try {
      const { ok, reason, settings } = await testCompanyModel(id, model);
      if (!ok) setFailed({ model, reason: reason ?? "" });
      onSaved(settings);
    } catch (cause) {
      setFailed({ model, reason: errorText(cause) });
    } finally {
      setTesting("");
    }
  }

  function choose(model: string) {
    onDraft({ model });
    if (!isTested(model, id, saved)) test(model);
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!check(event.currentTarget)) return;
    choose(String(new FormData(event.currentTarget).get(field)).trim());
  }

  const { model } = draft;
  const chosen: Model | null = model ? (list?.models.find((one) => one.id === model) ?? { id: model, label: model }) : null;
  const isGone = !!list && !!model && !typing && !list.models.some((one) => one.id === model);
  // A list that fails must not stop the admin: a typed ID still works.
  const typed = typing || !!listProblem;

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        {typed ? <Label htmlFor={field}>{text.modelId}</Label> : <p className="text-sm font-medium">{text.model}</p>}
        {!listProblem && (
          <Button variant="link" className="h-control px-0 text-accent" disabled={!!testing} onClick={() => setTyping(!typing)}>
            {typing ? text.modelPick : text.modelType}
          </Button>
        )}
      </div>

      {typed ? (
        <form noValidate onSubmit={submit} onInput={clear} className="space-y-2">
          <Input
            id={field} name={field} required defaultValue={model} pattern="\s*[A-Za-z0-9][\w.:\/@\-]{0,119}\s*" data-error={text.modelIdError}
            autoComplete="off" spellCheck={false} disabled={!!testing} className={`${FIELD} font-mono`}
            aria-invalid={!!errors[field]} aria-describedby={errors[field] ? `${field}-error` : undefined}
          />
          {errors[field] && <FieldError id={`${field}-error`}>{errors[field]}</FieldError>}
          <Button type="submit" variant="secondary" className={PILL} disabled={!!testing}>{text.test}</Button>
        </form>
      ) : !list ? (
        <Skeleton role="status" aria-label={text.loading} className="h-control w-full rounded-lg" />
      ) : (
        <Combobox
          items={list.models}
          autoHighlight
          value={chosen}
          disabled={!!testing}
          onValueChange={(next: Model | null) => next && choose(next.id)}
          itemToStringLabel={(one: Model) => (one.label === one.id ? one.id : `${one.label} ${one.id}`)}
          isItemEqualToValue={(a: Model, b: Model) => a.id === b.id}
        >
          <ComboboxTrigger
            aria-label={`${text.model}, ${name}: ${chosen?.label ?? text.modelSelect}`}
            render={<Button variant="outline" className={`${FIELD} w-full justify-between px-3 font-normal`} />}
          >
            <span className={`min-w-0 truncate ${chosen ? "" : "text-muted-foreground"}`}>{chosen?.label ?? text.modelSelect}</span>
          </ComboboxTrigger>
          <ComboboxContent>
            <ComboboxInput showTrigger={false} aria-label={text.modelSearch} placeholder={text.modelSearch} />
            <ComboboxEmpty>{text.modelNone}</ComboboxEmpty>
            <ComboboxList>
              {(one: Model) => (
                <ComboboxItem key={one.id} value={one} className="min-h-control">
                  <span className="min-w-0">
                    <span className="block truncate">{one.label}</span>
                    {one.label !== one.id && <span className="block truncate text-xs text-muted-foreground">{one.id}</span>}
                  </span>
                </ComboboxItem>
              )}
            </ComboboxList>
          </ComboboxContent>
        </Combobox>
      )}

      {listProblem && (
        <div className="flex flex-wrap items-center gap-2">
          <FieldError>{listProblem}</FieldError>
          <Button variant="secondary" className={PILL} onClick={() => { setListProblem(""); setAttempt((n) => n + 1); }}>{text.retry}</Button>
        </div>
      )}
      {isGone && <p className="text-sm text-warning">{text.modelGone}</p>}
      {list && !list.imageChecked && !typed && <p className="text-xs text-muted-foreground">{text.modelsUnchecked}</p>}

      <div role="status" className="space-y-2 text-sm">
        {testing ? (
          <Line icon={<Spinner />}>{text.testing}</Line>
        ) : failed && failed.model === model ? (
          <Line icon={<CircleAlert className="size-4 text-destructive" />}>{failed.reason}</Line>
        ) : isTested(model, id, saved) ? (
          <Line icon={<CircleCheck className="size-4 text-success" />}>{text.tested}</Line>
        ) : (
          model && <p className="text-muted-foreground">{text.notTested}</p>
        )}
      </div>
      {!typed && !testing && model && !isTested(model, id, saved) && (
        <Button variant="secondary" className={PILL} onClick={() => test(model)}>{text.test}</Button>
      )}
    </div>
  );
}

const Line = ({ icon, children }: { icon: ReactNode; children: ReactNode }) => (
  <p className="flex items-center gap-2">{icon}<span className="min-w-0">{children}</span></p>
);
