"use client";

import { ScanLine } from "lucide-react";
import { IconHeading } from "@/components/icon-heading";
import { useEffect, useState } from "react";
import { getPlanReading, savePlanReading, type PlanReading } from "@/api";
import { Choice } from "@/components/choice";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
  AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { ErrorText } from "../auth/parts";
import { errorText } from "../auth/session";
import { CompanyCard } from "./company-card";
import { bodyOf, choices, defaults, draftOf, isChanged, type Draft } from "./draft";
import { text } from "./text";

const PILL = "h-control rounded-full px-5";

/** The Room Tour 3D admin selects who reads the plans, and adds the keys and the models. */
export function PlanReadingScreen() {
  const [saved, setSaved] = useState<PlanReading | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [problem, setProblem] = useState("");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let current = true;
    getPlanReading().then(
      (next) => {
        if (!current) return;
        setSaved(next);
        setDraft(draftOf(next));
      },
      (cause) => current && setProblem(errorText(cause)),
    );
    return () => {
      current = false;
    };
  }, [attempt]);

  return (
    <div className="mx-auto w-full max-w-content space-y-6 px-6 pt-2 pb-10">
      <IconHeading icon={ScanLine} title={text.title} text={text.intro} />
      {problem ? (
        <Alert variant="destructive">
          <AlertDescription className="space-y-3">
            <p>{problem}</p>
            <Button variant="outline" className={PILL} onClick={() => { setProblem(""); setAttempt((n) => n + 1); }}>{text.retry}</Button>
          </AlertDescription>
        </Alert>
      ) : saved && draft ? (
        <Settings saved={saved} setSaved={setSaved} draft={draft} setDraft={setDraft} />
      ) : (
        <div role="status" aria-label={text.loading} className="space-y-6">
          <Skeleton className="h-56 rounded-2xl" />
          <div className="grid gap-4 md:grid-cols-2">{Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-96 rounded-2xl" />)}</div>
        </div>
      )}
    </div>
  );
}

function Settings({ saved, setSaved, draft, setDraft }: {
  saved: PlanReading;
  setSaved: (next: PlanReading) => void;
  draft: Draft;
  setDraft: (change: (old: Draft | null) => Draft | null) => void;
}) {
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState("");
  const [asking, setAsking] = useState(false);
  const changed = isChanged(draft, saved);
  const list = choices(draft, saved);
  const selected = list.find(({ id }) => id === draft.company);

  const change = (more: Partial<Draft>) => {
    setProblem("");
    setDraft((old) => old && { ...old, ...more });
  };

  async function save() {
    setSaving(true);
    setProblem("");
    try {
      const next = await savePlanReading(bodyOf(draft));
      setSaved(next);
      setDraft(() => draftOf(next));
    } catch (cause) {
      setProblem(errorText(cause));
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      {!saved.canSaveKeys && <ErrorText text={text.noKeys} />}

      <section className="panel grid gap-5 p-5 md:grid-cols-3">
        <div className="space-y-2">
          <p id="mode-name" className="text-sm font-medium">{text.mode}</p>
          <ToggleGroup
            aria-labelledby="mode-name"
            value={[draft.mode]}
            // An empty list means the chosen one was pressed again. Keep it.
            onValueChange={([mode]) => mode && change({ mode: mode as Draft["mode"] })}
            spacing={1}
            className="w-full rounded-full bg-surface-2"
          >
            {(["engine", "ai"] as const).map((mode) => (
              <ToggleGroupItem
                key={mode}
                value={mode}
                className="h-control flex-1 rounded-full px-4 text-muted-foreground transition-colors aria-pressed:bg-surface-3 aria-pressed:text-foreground"
              >
                {text[mode]}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
          <p className="text-xs text-muted-foreground">{text.modeHelp[draft.mode]}</p>
        </div>

        <div className="space-y-2">
          <Label htmlFor="ai-to-use">{text.company}</Label>
          <Choice
            id="ai-to-use"
            value={draft.company ?? ""}
            onValue={(company) => change({ company: company || null })}
            aria-describedby="ai-to-use-help"
            options={[
              { value: "", label: text.companyNone },
              ...list.map(({ id, label, ready }) => ({
                value: id,
                label: ready ? label : `${label} (${text.notReady})`,
                disabled: !ready && id !== draft.company,
              })),
            ]}
          />
          <p id="ai-to-use-help" className={`text-xs ${draft.mode === "ai" && !selected?.ready ? "text-warning" : "text-muted-foreground"}`}>
            {draft.mode === "ai" && !selected?.ready ? text.selectReady : text.companyHelp}
          </p>
        </div>

        <div className="space-y-2">
          <p className="text-sm font-medium">{text.fallback}</p>
          <p className="flex min-h-control items-center text-sm text-muted-foreground">
            {draft.mode === "ai" ? text.engine : selected?.ready ? selected.label : text.fallbackNone}
          </p>
        </div>
      </section>

      <div className="space-y-1">
        <h2 className="text-xl">{text.models}</h2>
        <p className="text-sm text-muted-foreground">{text.modelsIntro}</p>
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        {saved.companies.map((company) => (
          <CompanyCard
            key={company.id}
            company={company}
            saved={saved}
            draft={draft.companies[company.id]}
            inUse={draft.company === company.id}
            onDraft={(more) => {
              setProblem("");
              setDraft((old) => old && { ...old, companies: { ...old.companies, [company.id]: { ...old.companies[company.id], ...more } } });
            }}
            onSaved={setSaved}
            onRemoved={(next) => {
              setSaved(next);
              // The API does the same for the saved choice.
              if (draft.company === company.id) change({ mode: "engine", company: null });
            }}
          />
        ))}
      </div>

      <div className="sticky bottom-4 z-10 space-y-3 rounded-2xl bg-surface-2 p-3 shadow-float">
        <ErrorText text={problem} />
        <div className="flex flex-wrap items-center gap-2">
          <p role="status" className="mr-auto px-2 text-sm text-muted-foreground max-sm:w-full">{changed ? text.notSaved : text.saved}</p>
          <Button variant="ghost" className={`${PILL} max-sm:flex-1`} disabled={saving} onClick={() => setAsking(true)}>{text.reset}</Button>
          <Button className={`${PILL} max-sm:flex-1`} disabled={!changed || saving} onClick={save}>
            {saving && <Spinner />}
            {saving ? text.saving : text.save}
          </Button>
        </div>
      </div>

      <AlertDialog open={asking} onOpenChange={setAsking}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{text.resetTitle}</AlertDialogTitle>
            <AlertDialogDescription>{text.resetText}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className={PILL}>{text.cancel}</AlertDialogCancel>
            <Button variant="secondary" className={PILL} onClick={() => { setAsking(false); change(defaults(saved)); }}>{text.reset}</Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
