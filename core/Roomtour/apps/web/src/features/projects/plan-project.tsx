"use client";

import Link from "next/link";
import { useState } from "react";
import { Building2, ChevronDown } from "lucide-react";
import { changePlan, type PlanSummary, type Project } from "@/api";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Spinner } from "@/components/ui/spinner";
import { errorText } from "@/features/auth/session";
import { en } from "@/i18n/en";

const t = en.projects;
const CHIP =
  "relative flex h-10 max-w-full min-w-0 items-center gap-2 rounded-full bg-surface-2 px-3 text-sm text-muted-foreground transition-colors duration-[var(--duration-fast)] ease-standard hover:bg-surface-3 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none";

/** Which building this plan is in. A plan with no project can get one here. */
export function PlanProject({
  plan,
  projects,
  onChanged,
}: {
  plan: PlanSummary;
  /** Null: still loading, or not known. */
  projects: Project[] | null;
  onChanged: () => void;
}) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  if (!projects) return null;

  const project = projects.find((one) => one.id === plan.projectId);
  if (project) {
    return (
      <Link href={`/projects/${project.id}`} aria-label={t.openProjectOf(project.name)} className={CHIP}>
        <Building2 aria-hidden className="size-4 shrink-0" />
        <span className="truncate">{project.name}</span>
      </Link>
    );
  }
  const choices = projects.filter((one) => one.actions.includes("edit_plan"));
  // In a project that this person cannot see, or nothing to choose from.
  if (plan.projectId || !plan.canEdit || !choices.length) return null;

  async function put(projectId: string) {
    setSaving(true);
    setError("");
    try {
      await changePlan(plan.id, { projectId });
      onChanged();
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="min-w-0">
      <DropdownMenu>
        <DropdownMenuTrigger disabled={saving} aria-label={t.addToProjectFor(plan.name)} className={CHIP}>
          {saving ? <Spinner /> : <Building2 aria-hidden className="size-4 shrink-0" />}
          <span className="truncate">{t.addToProject}</span>
          <ChevronDown aria-hidden className="size-4 shrink-0" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="max-h-72 w-64 overflow-y-auto rounded-2xl p-2 shadow-overlay">
          {choices.map((one) => (
            <DropdownMenuItem key={one.id} className="h-10 cursor-pointer rounded-full px-3" onClick={() => put(one.id)}>
              <Building2 />
              <span className="truncate">{one.name}</span>
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      {error && <p role="alert" className="pt-1 text-sm text-destructive">{error}</p>}
    </div>
  );
}
