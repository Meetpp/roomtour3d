"use client";

import { useParams, useRouter } from "next/navigation";
import { useEffect } from "react";
import { LayoutPanelLeft, MapPin, Plus } from "lucide-react";
import { getProject } from "@/api";
import { Button } from "@/components/ui/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { AddPlanButton } from "@/features/architect-panel/add-plan";
import { AccessBadge, LoadError, Page, PILL, Rows, SampleBadge, useLoad } from "@/features/F19/parts";
import { ShareButton } from "@/features/F19/share-dialog";
import { en } from "@/i18n/en";
import { PlanRow } from "./plan-row";
import { ProjectMenu } from "./project-menu";
import { ProjectTabs } from "./project-tabs";
import { UnitsSection } from "./units-section";

const t = en.projects;
const READING_AGAIN_MS = 3000;

/** One project and its plans. The plans come from the API, nothing is sample. */
export function ProjectScreen() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { data: project, setData, error, reload } = useLoad(() => getProject(id));
  const reading = project?.plans.some((plan) => plan.status === "reading");

  // A plan that is still being read changes by itself. Ask again until it is done.
  useEffect(() => {
    if (!reading) return;
    const timer = window.setInterval(reload, READING_AGAIN_MS);
    return () => window.clearInterval(timer);
  }, [reading, reload]);

  if (!project) {
    return (
      <Page title={en.access.menu.projects}>
        {error ? <LoadError text={error} retry={reload} /> : <Rows count={2} />}
      </Page>
    );
  }

  const canAdd = project.actions.includes("edit_plan");
  const addPlan = canAdd && (
    <AddPlanButton className={PILL} projectId={project.id} projectName={project.name}>
      <Plus />
      {t.addPlan}
    </AddPlanButton>
  );

  return (
    <Page
      title={project.name}
      action={
        <div className="flex items-center gap-2">
          {project.plans.length > 0 && addPlan}
          <ProjectMenu
            project={project}
            onSaved={(saved) => setData({ ...project, ...saved })}
            onDeleted={() => router.replace("/projects")}
          />
        </div>
      }
    >
      <div className="flex flex-wrap items-center gap-2">
        <p className="flex min-w-0 items-center gap-1.5 text-sm text-muted-foreground">
          <MapPin aria-hidden className="size-4 shrink-0" />
          <span className="break-words">{project.address || t.noAddress}</span>
        </p>
        <AccessBadge access={project.access} />
        {project.is_sample && <SampleBadge />}
        {project.actions.includes("share_link") && <ShareButton project={project} />}
      </div>

      <ProjectTabs project={project} current="plans" />

      <section className="space-y-3">
        <h2 className="text-xl">{t.plans}</h2>
        {project.plans.length ? (
          <ul className="panel divide-y divide-border overflow-hidden">
            {project.plans.map((plan) => (
              <PlanRow key={plan.id} plan={plan} onDeleted={reload} onRemoved={reload} />
            ))}
          </ul>
        ) : (
          <Empty className="panel">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <LayoutPanelLeft />
              </EmptyMedia>
              <EmptyTitle>{t.noPlans}</EmptyTitle>
              <EmptyDescription>{t.noPlansText}</EmptyDescription>
            </EmptyHeader>
            {canAdd && (
              <EmptyContent>{addPlan}</EmptyContent>
            )}
          </Empty>
        )}
      </section>

      <UnitsSection project={project} />
    </Page>
  );
}
