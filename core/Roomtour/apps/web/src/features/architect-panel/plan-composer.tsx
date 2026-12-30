"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { FileText, Plus, X } from "lucide-react";
import { addPlan } from "@/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PlanErrorAlert } from "@/features/plan-to-home/parts/plan-error";
import { PLAN_FILE_TYPES, planFileProblem, planNameFrom } from "@/features/plan-to-home/plan-file";
import { planError, type PlanError } from "@/features/plan-to-home/use-plan";
import { en } from "@/i18n/en";
import { MagicButton } from "./magic-button";

const t = en.architectHome;

/** A small file is sent before a person can see the sparks, so the page waits for them. */
const SPARKS_MS = 700;
const sparksSeen = () =>
  new Promise((done) =>
    setTimeout(done, window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : SPARKS_MS)
  );

/** A copied picture has no name of its own: each browser calls it "image.png". A copied file keeps its name. */
const withName = (file: File) =>
  /^image\.\w+$/i.test(file.name) ? new File([file], file.name.replace(/^image/i, t.pasted), { type: file.type }) : file;

/** The plan file that waits in the bar. The screen holds it, because a file can drop anywhere on it. */
export function usePlanFile() {
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState<PlanError | null>(null);
  const [sending, setSending] = useState(false);

  /** False when the file cannot be a plan. The reason is then in `error`. */
  function take(next: File | undefined): boolean {
    if (!next) return false;
    const problem = planFileProblem(next);
    setError(problem ? { message: problem, signIn: false } : null);
    if (!problem) setFile(next);
    return !problem;
  }

  return { file, setFile, error, setError, sending, setSending, take };
}

/**
 * The one way to add a plan, on every page: a name and a plan file, and the reading starts. The
 * check screen asks the questions. With a `projectId`, the plan goes into that project.
 */
export function PlanComposer({ plan, projectId }: { plan: ReturnType<typeof usePlanFile>; projectId?: string }) {
  const router = useRouter();
  const picker = useRef<HTMLInputElement>(null);
  const form = useRef<HTMLFormElement>(null);
  const [name, setName] = useState("");
  const { file, setFile, error, setError, sending, setSending, take } = plan;

  // Next.js keeps this page alive behind the check screen. Without this, a person who comes
  // back finds the old file, still "Sending".
  useEffect(
    () => () => {
      setSending(false);
      setName("");
      setFile(null);
      setError(null);
    },
    [setFile, setError, setSending]
  );

  // Paste works anywhere on the page, as a drop does.
  useEffect(() => {
    function paste(event: ClipboardEvent) {
      const copied = event.clipboardData?.files[0];
      if (!copied || sending) return;
      // An open dialog gets the file, not the page behind it.
      const dialog = document.querySelector("[data-slot=dialog-content]");
      if (dialog && !dialog.contains(form.current)) return;
      // Some apps copy a text together with a picture of it. In a field, the person wants the text.
      const inField = event.target instanceof Element && event.target.closest("input, textarea, [contenteditable]");
      if (inField && event.clipboardData?.getData("text/plain")) return;
      event.preventDefault();
      take(withName(copied));
    }
    document.addEventListener("paste", paste);
    return () => document.removeEventListener("paste", paste);
  });

  async function send(chosen: File) {
    setError(null);
    setSending(true);
    try {
      router.prefetch("/check");
      const [added] = await Promise.all([addPlan(name.trim() || planNameFrom(chosen), chosen, projectId), sparksSeen()]);
      router.push(`/check?plan=${encodeURIComponent(added.id)}`, { transitionTypes: ["magic"] });
    } catch (cause) {
      setError(planError(cause));
      setSending(false);
    }
  }

  const pick = () => picker.current?.click();

  function submit(event: FormEvent) {
    event.preventDefault();
    if (sending) return;
    if (file) send(file);
    // No file yet: choose one. The reading starts only when the person presses the button again.
    else pick();
  }

  return (
    <div className="w-full max-w-2xl space-y-3">
      <form ref={form} noValidate onSubmit={submit} className="panel-float p-2">
        {file && (
          <div className="flex animate-[var(--animate-pop)] items-center gap-2 pb-2">
            <span className="flex min-w-0 items-center gap-2 rounded-full bg-surface-2 pl-4 text-sm">
              <FileText aria-hidden className="size-4 shrink-0 text-muted-foreground" />
              <span className="truncate">{file.name}</span>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="size-control rounded-full"
                aria-label={t.removeFile(file.name)}
                disabled={sending}
                onClick={() => setFile(null)}
              >
                <X />
              </Button>
            </span>
          </div>
        )}
        <div className="flex items-center gap-1 sm:gap-2">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-12 shrink-0 rounded-full"
            aria-label={file ? t.changeFile : t.chooseFile}
            title={file ? t.changeFile : t.chooseFile}
            disabled={sending}
            onClick={pick}
          >
            <Plus className="size-5" />
          </Button>
          <Input
            name="name"
            aria-label={t.name}
            placeholder={file ? t.nameWithFile : t.nameWithoutFile}
            maxLength={120}
            autoComplete="off"
            value={name}
            disabled={sending}
            onChange={(event) => setName(event.target.value)}
            className="h-12 min-w-0 flex-1 rounded-full border-transparent bg-transparent px-2 text-base focus-visible:border-transparent focus-visible:ring-0 md:text-base dark:bg-transparent"
          />
          <MagicButton sending={sending} label={t.start} sendingLabel={t.sending} />
        </div>
        <input
          ref={picker}
          type="file"
          accept={PLAN_FILE_TYPES.join(",")}
          className="sr-only"
          tabIndex={-1}
          aria-label={t.chooseFile}
          onChange={(event) => {
            const chosen = event.target.files?.[0];
            // So the same file can be selected again after an error.
            event.target.value = "";
            take(chosen);
          }}
        />
      </form>
      {error && (
        <div className="rounded-2xl bg-background">
          <PlanErrorAlert error={error} title={t.failed} />
        </div>
      )}
    </div>
  );
}
