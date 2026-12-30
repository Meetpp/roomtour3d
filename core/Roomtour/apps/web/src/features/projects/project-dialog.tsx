"use client";

import { useState, type FormEvent } from "react";
import { changeProject, createProject, type Project } from "@/api";
import { notify } from "@/components/notify";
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
import { errorText } from "@/features/auth/session";
import { useFormErrors } from "@/hooks/use-form-errors";
import { en } from "@/i18n/en";

const t = en.projects;

/** Create a project, or change the name and address of one. */
export function ProjectDialog({
  project,
  open,
  onOpenChange,
  onSaved,
}: {
  /** Empty: a new project. */
  project?: Pick<Project, "id" | "name" | "address">;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSaved: (project: Project) => void;
}) {
  const fields = useFormErrors();
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    const form = event.currentTarget;
    if (!fields.check(form)) return;
    const data = new FormData(form);
    const name = String(data.get("name")).trim();
    const address = String(data.get("address")).trim();
    setSaving(true);
    try {
      const saved = project
        ? await changeProject(project.id, name, address)
        : await createProject(name, address);
      notify.success(project ? t.saved : t.created);
      onSaved(saved);
      onOpenChange(false);
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) setError("");
        onOpenChange(next);
      }}
    >
      <DialogContent className="rounded-2xl p-6 sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{project ? t.editTitle : t.newTitle}</DialogTitle>
          {!project && <DialogDescription>{t.newText}</DialogDescription>}
        </DialogHeader>
        {/* A new key on each open starts the fields from the project again. */}
        <form key={String(open)} noValidate onSubmit={submit} onInput={fields.clear} className="space-y-5">
          <FieldGroup className="gap-4">
            <Field data-invalid={!!fields.errors.name}>
              <FieldLabel htmlFor="project-name" className={REQUIRED}>{t.name}</FieldLabel>
              <Input
                id="project-name"
                name="name"
                required
                maxLength={100}
                defaultValue={project?.name ?? ""}
                aria-invalid={!!fields.errors.name}
                className="h-10"
              />
              <FieldError>{fields.errors.name}</FieldError>
            </Field>
            <Field data-invalid={!!fields.errors.address}>
              <FieldLabel htmlFor="project-address">{t.address}</FieldLabel>
              <Input
                id="project-address"
                name="address"
                maxLength={200}
                defaultValue={project?.address ?? ""}
                aria-invalid={!!fields.errors.address}
                className="h-10"
              />
              <FieldError>{fields.errors.address}</FieldError>
            </Field>
          </FieldGroup>
          {error && (
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}
          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" className="h-10 rounded-full px-5" onClick={() => onOpenChange(false)}>
              {t.cancel}
            </Button>
            <Button type="submit" className="h-10 rounded-full px-5" disabled={saving}>
              {saving && <Spinner />}
              {saving ? t.saving : project ? t.save : t.create}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
