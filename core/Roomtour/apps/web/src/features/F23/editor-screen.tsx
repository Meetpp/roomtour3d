"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Bold, CircleCheck, ExternalLink, Heading, List, ShieldCheck, type LucideIcon } from "lucide-react";
import {
  getAdminPolicy,
  publishPolicy,
  savePolicyDraft,
  type AdminPolicy,
  type PolicyText,
  type PolicyVersion,
} from "@/api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { FieldError } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Textarea } from "@/components/ui/textarea";
import { ErrorText } from "@/features/auth/parts";
import { errorText } from "@/features/auth/session";
import { LoadError, Page, PILL, Rows, useLoad } from "@/features/F19/parts";
import { useFormErrors } from "@/hooks/use-form-errors";
import { en } from "@/i18n/en";
import { dayOf, PolicyBody, PolicyVersionLine } from "./policy-body";
import { format, type Mark } from "./policy-text";

const t = en.policy;
const NOTHING: PolicyText = { title: t.pageTitle, text: "", sentence: "" };
const FIELDS = ["title", "text", "sentence"] as const;
const isSame = (a: PolicyText, b: PolicyText) => FIELDS.every((field) => a[field].trim() === b[field].trim());
const timeOf = (value: string) => new Date(value).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });

/** The Room Tour 3D admin edits the policy and publishes it. The API refuses every other role too. */
export function PolicyEditorScreen() {
  const { data, setData, error, reload } = useLoad(getAdminPolicy);
  const online = data?.versions.at(0);

  return (
    <Page
      icon={ShieldCheck}
      title={t.title}
      text={data ? (online ? t.online(online.number, dayOf(online.published_at)) : t.nothingOnline) : undefined}
      action={
        <Button variant="secondary" className={PILL} nativeButton={false} render={<Link href="/privacy" target="_blank" />}>
          <ExternalLink />
          {t.openPage}
        </Button>
      }
    >
      {data ? (
        <>
          {/* After a publication the editor starts again with the text that is online. */}
          <Editor key={online?.number ?? "none"} data={data} onSaved={(draft) => setData({ ...data, draft })} onPublished={reload} />
          <History versions={data.versions} />
        </>
      ) : error ? (
        <LoadError text={error} retry={reload} />
      ) : (
        <Rows count={2} className="h-80" />
      )}
    </Page>
  );
}

function Editor({ data, onSaved, onPublished }: {
  data: AdminPolicy;
  onSaved: (draft: AdminPolicy["draft"]) => void;
  onPublished: () => Promise<void>;
}) {
  const online: PolicyText = data.versions.at(0) ?? NOTHING;
  const saved = data.draft ?? online;
  const [now, setNow] = useState<PolicyText>({ title: saved.title, text: saved.text, sentence: saved.sentence });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [publishing, setPublishing] = useState(false);
  const isSaved = isSame(now, saved);
  const isOnline = isSame(now, online);

  // The browser asks before it closes a page with text that is not saved.
  useEffect(() => {
    if (isSaved) return;
    const ask = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", ask);
    return () => window.removeEventListener("beforeunload", ask);
  }, [isSaved]);

  async function save(): Promise<boolean> {
    setBusy(true);
    setError("");
    try {
      onSaved(await savePolicyDraft(now));
      return true;
    } catch (cause) {
      setError(errorText(cause));
      return false;
    } finally {
      setBusy(false);
    }
  }

  const change = (field: keyof PolicyText) => (value: string) => setNow((old) => ({ ...old, [field]: value }));
  const status = isOnline ? t.same : isSaved && data.draft ? t.saved(timeOf(data.draft.saved_at)) : t.notSaved;

  return (
    <div className="grid items-start gap-4 lg:grid-cols-2">
      <form
        noValidate
        className="panel min-w-0 space-y-5 p-4 sm:p-6"
        onSubmit={(event) => {
          event.preventDefault();
          save();
        }}
      >
        <h2 className="text-base">{t.edit}</h2>
        <Line label={t.fieldTitle} value={now.title} onChange={change("title")} maxLength={100} />
        <TextField value={now.text} onChange={change("text")} />
        <Line label={t.fieldSentence} hint={t.sentenceHint} value={now.sentence} onChange={change("sentence")} maxLength={300} />
        <ErrorText text={error} />
        <div className="flex flex-wrap items-center gap-3">
          <Button
            className={PILL}
            disabled={busy || isOnline}
            onClick={async () => {
              // The server publishes the saved draft, so the last changes go there first.
              if (isSaved || (await save())) setPublishing(true);
            }}
          >
            {t.publish}
          </Button>
          <Button type="submit" variant="secondary" className={PILL} disabled={busy || isSaved}>
            {busy ? en.auth.working : t.saveDraft}
          </Button>
          <p role="status" className="min-w-0 flex-1 basis-48 text-sm text-muted-foreground">{status}</p>
        </div>
      </form>

      <section aria-labelledby="policy-preview" className="panel min-w-0 space-y-4 p-4 sm:p-6 lg:sticky lg:top-0 lg:max-h-[calc(100dvh-6rem)] lg:overflow-y-auto">
        <h2 id="policy-preview" className="text-base">{t.preview}</h2>
        {now.text.trim() ? (
          <>
            <p className="text-3xl font-medium tracking-tight text-balance break-words">{now.title}</p>
            <PolicyBody text={now.text} />
          </>
        ) : (
          <p className="text-sm text-muted-foreground">{t.empty}</p>
        )}
      </section>

      <PublishDialog open={publishing} onOpenChange={setPublishing} next={data.next} onPublished={onPublished} />
    </div>
  );
}

function Line({ label, hint, value, onChange, maxLength }: {
  label: string;
  hint?: string;
  value: string;
  onChange: (value: string) => void;
  maxLength: number;
}) {
  const id = useId();
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        value={value}
        maxLength={maxLength}
        className="h-10"
        aria-describedby={hint ? `${id}-hint` : undefined}
        onChange={(event) => onChange(event.target.value)}
      />
      {hint && <p id={`${id}-hint`} className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

const MARKS: { mark: Mark; icon: LucideIcon }[] = [
  { mark: "heading", icon: Heading },
  { mark: "bold", icon: Bold },
  { mark: "list", icon: List },
];

function TextField({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const box = useRef<HTMLTextAreaElement>(null);
  const [selection, setSelection] = useState<{ start: number; end: number } | null>(null);

  // React writes the new text first. Then the same words are selected again.
  useEffect(() => {
    if (!selection) return;
    box.current?.focus();
    box.current?.setSelectionRange(selection.start, selection.end);
  }, [selection]);

  function put(mark: Mark) {
    if (!box.current) return;
    const { text, start, end } = format(value, box.current.selectionStart, box.current.selectionEnd, mark);
    onChange(text);
    setSelection({ start, end });
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Label htmlFor="policy-text">{t.fieldText}</Label>
        <div className="flex gap-1">
          {MARKS.map(({ mark, icon: Icon }) => (
            <Button
              key={mark}
              variant="ghost"
              size="icon"
              className="size-control rounded-full"
              aria-label={t.marks[mark]}
              title={t.marks[mark]}
              // The selection stays in the text.
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => put(mark)}
            >
              <Icon />
            </Button>
          ))}
        </div>
      </div>
      <Textarea
        ref={box}
        id="policy-text"
        rows={16}
        maxLength={50_000}
        value={value}
        className="max-h-[60dvh] min-h-80"
        aria-describedby="policy-text-hint"
        onChange={(event) => onChange(event.target.value)}
      />
      <p id="policy-text-hint" className="text-xs text-muted-foreground">{t.textHint}</p>
    </div>
  );
}

function PublishDialog({ open, onOpenChange, next, onPublished }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  next: AdminPolicy["next"];
  onPublished: () => Promise<void>;
}) {
  const [kind, setKind] = useState<"small" | "important">("small");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const fields = useFormErrors();

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    if (!fields.check(form)) return;
    setBusy(true);
    setError("");
    try {
      await publishPolicy(kind === "important", String(new FormData(form).get("what_changed")));
      onOpenChange(false);
      await onPublished();
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      setBusy(false);
    }
  }

  const choice = (value: "small" | "important", title: string, text: string): ReactNode => (
    <Label className="cursor-pointer items-start gap-3 rounded-lg p-3 leading-normal hover:bg-surface-hover has-data-checked:bg-surface-3">
      <RadioGroupItem value={value} className="mt-0.5" />
      <span className="space-y-0.5">
        <span className="block">{title}</span>
        <span className="block font-normal text-muted-foreground">{text}</span>
      </span>
    </Label>
  );

  return (
    <Dialog open={open} onOpenChange={(now) => !busy && onOpenChange(now)}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-2xl p-6 sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t.publishTitle}</DialogTitle>
          <DialogDescription>{t.publishText}</DialogDescription>
        </DialogHeader>
        <form noValidate className="space-y-4" onSubmit={submit} onInput={fields.clear}>
          <RadioGroup aria-label={t.kind} value={kind} onValueChange={(value) => setKind(value as typeof kind)}>
            {choice("small", t.small(next.small), t.smallText)}
            {choice("important", t.important(next.important), t.importantText)}
          </RadioGroup>
          <div className="space-y-2">
            <Label htmlFor="what_changed">{t.fieldWhat}</Label>
            <Input
              id="what_changed"
              name="what_changed"
              required
              maxLength={300}
              className="h-10"
              aria-invalid={!!fields.errors.what_changed}
              aria-describedby="what_changed-hint"
            />
            {fields.errors.what_changed && <FieldError>{fields.errors.what_changed}</FieldError>}
            <p id="what_changed-hint" className="text-xs text-muted-foreground">{t.whatHint}</p>
          </div>
          <ErrorText text={error} />
          <Button type="submit" disabled={busy} className="h-10 w-full rounded-full">
            {busy ? en.auth.working : t.publishNow(next[kind])}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function History({ versions }: { versions: PolicyVersion[] }) {
  const [shown, setShown] = useState<PolicyVersion | null>(null);
  const [open, setOpen] = useState(false);
  if (!versions.length) return null;

  return (
    <section aria-labelledby="policy-history" className="space-y-4">
      <div className="space-y-1">
        <h2 id="policy-history" className="text-xl">{t.history}</h2>
        <p className="text-sm text-muted-foreground">{t.historyText}</p>
      </div>
      <ul className="panel divide-y divide-border px-4 sm:px-6">
        {versions.map((version, index) => (
          <li key={version.number} className="flex flex-wrap items-center gap-x-6 gap-y-3 py-4">
            <div className="min-w-0 flex-1 basis-64 space-y-1">
              <h3 className="flex flex-wrap items-center gap-2 text-base">
                {t.version(version.number, dayOf(version.published_at))}
                {index === 0 && (
                  <Badge variant="secondary">
                    <CircleCheck aria-hidden className="text-success" />
                    {t.isOnline}
                  </Badge>
                )}
              </h3>
              <p className="text-sm break-words text-muted-foreground">{version.what_changed}</p>
            </div>
            <dl className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
              {(Object.keys(t.answers) as (keyof typeof t.answers)[]).map((kind) => (
                <div key={kind}>
                  <dt className="text-xs text-muted-foreground">{t.answers[kind]}</dt>
                  <dd className="tabular-nums">{version.answers[kind]}</dd>
                </div>
              ))}
            </dl>
            <Button
              variant="secondary"
              className={PILL}
              aria-label={t.showLabel(version.number)}
              onClick={() => {
                setShown(version);
                setOpen(true);
              }}
            >
              {t.show}
            </Button>
          </li>
        ))}
      </ul>

      <Dialog open={open} onOpenChange={setOpen}>
        {/* The text stays while the window closes, so it does not jump. */}
        {shown && (
          <DialogContent className="flex max-h-[calc(100dvh-2rem)] flex-col gap-4 rounded-2xl p-6 sm:max-w-xl">
            <DialogHeader className="pr-8">
              <DialogTitle>{shown.title}</DialogTitle>
              <DialogDescription>{shown.sentence}</DialogDescription>
            </DialogHeader>
            <div tabIndex={0} role="region" aria-label={shown.title} className="min-h-0 space-y-4 overflow-y-auto rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring">
              <PolicyVersionLine policy={shown} />
              <PolicyBody text={shown.text} className="text-sm" />
            </div>
          </DialogContent>
        )}
      </Dialog>
    </section>
  );
}
