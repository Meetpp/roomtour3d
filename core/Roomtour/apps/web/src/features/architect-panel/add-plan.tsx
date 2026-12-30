"use client";

import { useEffect, useState, type ComponentProps, type ReactNode } from "react";
import { getProjects, type Project } from "@/api";
import { Choice } from "@/components/choice";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { en } from "@/i18n/en";
import { cn } from "@/lib/utils";
import { PlanComposer, usePlanFile } from "./plan-composer";

const t = en.addPlan;

/** The project that the plan goes into. Shows nothing for a person with no project. */
function ProjectChoice({ value, disabled, onChange }: { value: string; disabled: boolean; onChange: (id: string) => void }) {
  const [projects, setProjects] = useState<Project[]>([]);
  useEffect(() => {
    let open = true;
    // Without the list, the plan gets no project. "Attach a plan" can add it later.
    getProjects().then(
      (all) => open && setProjects(all.filter((project) => project.actions.includes("edit_plan"))),
      () => {}
    );
    return () => {
      open = false;
    };
  }, []);

  if (!projects.length) return null;
  return (
    <div className="space-y-1.5">
      <Label htmlFor="plan-project">{t.project}</Label>
      <Choice
        id="plan-project"
        value={value}
        disabled={disabled}
        onValue={onChange}
        options={[{ value: "", label: t.noProject }, ...projects.map((project) => ({ value: project.id, label: project.name }))]}
        className="bg-surface-2 dark:bg-surface-2"
      />
    </div>
  );
}

/** The upload bar of the Home page, for a dialog. A file can drop anywhere on it. */
export function AddPlanForm({
  plan,
  projectId = "",
  fixed = false,
}: {
  plan: ReturnType<typeof usePlanFile>;
  projectId?: string;
  /** The page already says which project it is, so we do not ask. */
  fixed?: boolean;
}) {
  const [chosen, setChosen] = useState(projectId);
  const [dragging, setDragging] = useState(false);

  return (
    <div
      onDragOver={(event) => {
        if (!event.dataTransfer.types.includes("Files")) return;
        event.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(event) => {
        // Leaving for an element inside is not leaving.
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false);
      }}
      onDrop={(event) => {
        event.preventDefault();
        setDragging(false);
        if (!plan.sending) plan.take(event.dataTransfer.files[0]);
      }}
      className={cn(
        "min-w-0 space-y-4 rounded-3xl border border-dashed border-border-strong p-3 sm:p-4",
        "transition-colors duration-[var(--duration-fast)] ease-[var(--ease-standard)]",
        dragging && "border-accent bg-accent-muted"
      )}
    >
      <p className="px-1 text-sm text-muted-foreground">{dragging ? t.drop : t.files}</p>
      <PlanComposer plan={plan} projectId={chosen || undefined} />
      {!fixed && <ProjectChoice value={chosen} disabled={plan.sending} onChange={setChosen} />}
    </div>
  );
}

/** "Add a plan" on every page. It opens the upload in place, and then the check page asks the questions. */
export function AddPlanButton({
  projectId,
  projectName,
  children = t.button,
  ...button
}: {
  projectId?: string | null;
  projectName?: string;
  children?: ReactNode;
} & Omit<ComponentProps<typeof Button>, "onClick" | "children">) {
  const [open, setOpen] = useState(false);
  const plan = usePlanFile();
  // Next.js keeps this page alive behind the check screen. A person who comes back finds it closed.
  useEffect(() => () => setOpen(false), []);

  return (
    <>
      <Button {...button} onClick={() => setOpen(true)}>
        {children}
      </Button>
      {/* While the file is on its way, the dialog stays: the next page opens by itself. */}
      <Dialog open={open} onOpenChange={(next) => (next || !plan.sending) && setOpen(next)}>
        <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>{projectName ? t.titleIn(projectName) : t.title}</DialogTitle>
            <DialogDescription>{t.text}</DialogDescription>
          </DialogHeader>
          <AddPlanForm plan={plan} projectId={projectId ?? ""} fixed={!!projectId} />
        </DialogContent>
      </Dialog>
    </>
  );
}
