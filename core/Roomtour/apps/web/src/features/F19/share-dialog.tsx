"use client";

import { useState } from "react";
import { Share2 } from "lucide-react";
import { createShareLink, type Project } from "@/api";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { errorText } from "@/features/auth/session";
import { LinkButtons } from "@/features/F11/link-buttons";
import { addressOf } from "@/features/F11/own-changes";
import { en } from "@/i18n/en";
import { AccessNote } from "./access-note";
import { LoadError, PILL } from "./parts";

const t = en.access;

export function ShareButton({ project }: { project: Project }) {
  const [open, setOpen] = useState(false);
  const [link, setLink] = useState<{ url: string; code: string | null; hasHome: boolean } | null>(null);
  const [error, setError] = useState("");

  async function make() {
    setError("");
    try {
      const made = await createShareLink(project.id);
      const url = window.location.origin + addressOf(`/s/${made.key}`, null, null, made.organization_code);
      setLink({ url, code: made.referral_code, hasHome: made.has_home });
    } catch (cause) {
      setError(errorText(cause));
    }
  }

  function change(next: boolean) {
    setOpen(next);
    // Each time: somebody can finish the first plan of the project in the meantime. The link stays the same.
    if (next) make();
  }

  return (
    <>
      <Button variant="secondary" className={PILL} onClick={() => change(true)}>
        <Share2 />
        {t.share}
      </Button>
      <Dialog open={open} onOpenChange={change}>
        <DialogContent className="rounded-2xl p-6 sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t.shareTitle(project.name)}</DialogTitle>
            <DialogDescription>{link ? t.shareText(link.code) : en.auth.loading}</DialogDescription>
          </DialogHeader>

          {error && <LoadError text={error} retry={make} />}
          {!link && !error && <Skeleton className="h-24 rounded-lg" />}
          {link && (
            <>
              {!link.hasHome && <p className="rounded-lg bg-surface-3 p-3">{t.shareNoHome}</p>}
              {project.access !== "anyone" && (
                <AccessNote
                  access={project.access}
                  projectId={project.id}
                  canChange={project.actions.includes("set_access_and_price")}
                  className="rounded-lg bg-surface-3"
                />
              )}
              <div className="space-y-2">
                <Label htmlFor="share-link">{t.shareLink}</Label>
                <Input
                  id="share-link"
                  readOnly
                  value={link.url}
                  className="h-10"
                  onFocus={(event) => event.target.select()}
                />
              </div>
              <div className="flex flex-wrap gap-2">
                <LinkButtons main url={link.url} project={project.name} />
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
