"use client";

import { useRef, useState } from "react";
import { t } from "@/messages";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { Group, Note } from "./parts";

export function SavePanel({
  design, saved, viewer, dirty, consent, link, onConsent, onSave, onFresh,
}: {
  /** Only for a plan of a business: the state of its saved design. The save then goes on the plan, with no copy and no consent. */
  design?: "loading" | "failed" | "ready";
  /** True when this browser owns a saved copy. */
  saved: boolean;
  /** True when this is the copy of a different person. */
  viewer: boolean;
  dirty: boolean;
  consent: boolean;
  link: string | null;
  onConsent: (on: boolean) => void;
  onSave: () => Promise<void>;
  onFresh: () => void;
}) {
  const [busy, setBusy] = useState(false);
  // The button is off only after the next draw. Without this, a fast double click saves two copies.
  const saving = useRef(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState("");

  // A save now could replace a design that this person did not see.
  const blocked = !!design && design !== "ready";

  async function save() {
    if (saving.current || blocked) return;
    saving.current = true;
    setBusy(true);
    setError("");
    try {
      await onSave();
    } catch (e) {
      setError((e as Error).message);
    }
    saving.current = false;
    setBusy(false);
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(link!);
      setCopied(t("save.linkCopied"));
    } catch {
      setCopied(t("save.linkFailed", { link: link! }));
    }
  }

  return (
    <Group title={t(design ? "design.title" : "save.title")} text={t(design ? "design.text" : viewer ? "save.viewer" : "save.text")}>
      {!design && <div className="flex items-start justify-between gap-3 rounded-2xl bg-surface-2 p-4">
        <div className="space-y-1">
          <Label htmlFor="consent">{t("save.consent")}</Label>
          <p className="text-sm text-muted-foreground">{t("save.consentText")}</p>
        </div>
        <Switch id="consent" checked={consent} onCheckedChange={onConsent} />
      </div>}
      <Button className="h-control w-full rounded-full" disabled={busy || blocked || (saved && !dirty)} onClick={save}>
        {busy && <Spinner />}{t(design ? "design.button" : saved ? "save.again" : "save.button")}
      </Button>
      <div aria-live="polite" className="space-y-2 empty:hidden">
        {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
        {blocked && <p className="text-sm">{t(design === "loading" ? "design.loading" : "design.blocked")}</p>}
        {!error && !blocked && (saved || dirty) && <p className="text-sm">{t(dirty ? "save.unsaved" : design ? "design.done" : "save.done")}</p>}
      </div>
      <div className="grid gap-2">
        {link && !viewer && <Button variant="secondary" className="h-control rounded-full" onClick={copy}>{t("save.copyLink")}</Button>}
        <Button variant="ghost" className="h-control rounded-full" onClick={onFresh}>{t(design ? "design.fresh" : "save.fresh")}</Button>
      </div>
      {copied && <p role="status" className="text-sm break-all">{copied}</p>}
      <Note>{t("label.estimateHelp")}</Note>
    </Group>
  );
}
