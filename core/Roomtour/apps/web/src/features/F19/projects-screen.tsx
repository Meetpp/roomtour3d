"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type CSSProperties } from "react";
import { ArrowRight, Building2, MapPin, Plus, UsersRound } from "lucide-react";
import { getProjectPage, type PlanSummary, type Project, type Role } from "@/api";
import { ListPager } from "@/components/list-pager";
import { GRID_SIZES, useListParams } from "@/hooks/use-list-params";
import { usePaged } from "@/hooks/use-paged";
import { activeModule, MENU } from "@/components/shell/role-menu";
import { AddPlanButton } from "@/features/architect-panel/add-plan";
import { can } from "@/lib/permissions";
import { Button } from "@/components/ui/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { Waiting } from "@/features/auth/parts";
import { errorText, useMe } from "@/features/auth/session";
import { en } from "@/i18n/en";
import { AccessBadge, LoadError, Page, PILL, SampleBadge } from "./parts";
import { ProjectDialog } from "@/features/projects/project-dialog";
import { ProjectMenu } from "@/features/projects/project-menu";
import { BuildingArt } from "@/features/projects/building-art";
import { PlanStates } from "@/features/projects/plan-states";
import { hasPeoplePage } from "@/features/projects/project-tabs";
import { useProjectPlans } from "@/features/projects/use-project-plans";
import { ShareButton } from "./share-dialog";

const t = en.access;

const TEXT: Partial<Record<Role, string>> = {
  executive: t.projectsText.mine,
  agent: t.projectsText.agent,
  individual: t.projectsText.home,
};

export function ProjectsScreen() {
  const router = useRouter();
  const { me, error: meError, reload: reloadMe } = useMe();
  const list = useListParams({ sizes: GRID_SIZES });
  const { data, error: failed, reload } = usePaged(getProjectPage, list.query, list.toPage);
  const projects = data?.items ?? null;
  const error = failed ? errorText(failed) : "";
  const [creating, setCreating] = useState(false);
  // An agent may not read the list of plans, so their cards show no states.
  const { plansOf, loading: plansLoading } = useProjectPlans(
    projects?.map((project) => project.id) ?? [],
    can(me?.role, "edit_plan")
  );

  if (!me) return <Waiting error={meError} retry={reloadMe} />;
  const id = activeModule(me.role, "/projects") ?? "projects";
  const isAgent = me.role === "agent";
  // The same roles as "Add a plan". A project groups the plans of one building.
  const canMake = can(me.role, "edit_plan");
  const actions = canMake && (
    <div className="flex flex-wrap gap-2">
      {/* A role with the Plans page adds a plan there, so this page is about buildings only. */}
      {!MENU[me.role].includes("plansToCheck") && (
        <AddPlanButton variant="outline" className={PILL}>
          <Plus />
          {t.addPlan}
        </AddPlanButton>
      )}
      <Button className={PILL} onClick={() => setCreating(true)}>
        <Plus />
        {en.projects.newProject}
      </Button>
    </div>
  );

  return (
    <Page
      icon={Building2}
      title={t.menu[id]}
      text={TEXT[me.role] ?? t.projectsText.all}
      action={data?.total ? actions : undefined}
    >
      {error && <LoadError text={error} retry={reload} />}
      {!projects && !error && (
        <div role="status" aria-label={en.auth.loading} className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {[0, 1, 2].map((index) => <Skeleton key={index} className="h-80 rounded-2xl" />)}
        </div>
      )}
      {data?.total === 0 && (
        <Empty className="panel">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <Building2 />
            </EmptyMedia>
            <EmptyTitle>{t.projectsEmpty}</EmptyTitle>
            <EmptyDescription>
              {isAgent ? t.projectsEmptyText.agent : t.projectsEmptyText.other}
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent>{actions}</EmptyContent>
        </Empty>
      )}
      {!!projects?.length && (
        <ul className="stagger grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {projects.map((project, index) => (
            <li key={project.id} style={{ "--stagger-index": Math.min(index, 5) } as CSSProperties}>
              <ProjectCard
                project={project}
                plans={plansOf(project.id)}
                plansLoading={plansLoading}
                showBuilder={isAgent}
                onChanged={reload}
              />
            </li>
          ))}
        </ul>
      )}
      {data && (
        <ListPager list={list} total={data.total} />
      )}
      <Button variant="ghost" className={PILL} nativeButton={false} render={<Link href="/homes" />}>
        {t.sampleHomes}
        <ArrowRight />
      </Button>
      {canMake && (
        <ProjectDialog
          open={creating}
          onOpenChange={setCreating}
          onSaved={(made) => router.push(`/projects/${made.id}`)}
        />
      )}
    </Page>
  );
}

/** An agent can work for more than one builder, so their cards say whose project it is. */
function ProjectCard({
  project,
  plans,
  plansLoading,
  showBuilder,
  onChanged,
}: {
  project: Project;
  /** Null: not known. */
  plans: PlanSummary[] | null;
  plansLoading: boolean;
  showBuilder: boolean;
  onChanged: () => void;
}) {
  return (
    <article className="interactive panel relative flex h-full flex-col overflow-hidden">
      <div className="blueprint grid h-36 shrink-0 place-items-center border-b border-border bg-surface-2">
        {plansLoading ? <Skeleton className="h-24 w-28" /> : <BuildingArt plans={plans} className="h-32" />}
      </div>
      <div className="absolute top-3 left-3 flex flex-wrap gap-2">
        <AccessBadge access={project.access} />
        {project.is_sample && <SampleBadge />}
      </div>
      <div className="flex flex-1 flex-col gap-4 p-4">
        <div className="flex items-start gap-2">
          <div className="min-w-0 flex-1 space-y-1">
            <h2 className="text-base break-words">
              {/* The link covers the card. The other controls lie on top of it. */}
              <Link
                href={`/projects/${project.id}`}
                className="outline-none after:absolute after:inset-0 after:rounded-2xl focus-visible:after:ring-2 focus-visible:after:ring-ring focus-visible:after:ring-inset"
              >
                {project.name}
              </Link>
            </h2>
            <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
              <MapPin aria-hidden className="size-4 shrink-0" />
              <span className="min-w-0 break-words">{project.address || en.projects.noAddress}</span>
            </p>
            {showBuilder && project.organization_name && <p className="text-sm break-words">{project.organization_name}</p>}
          </div>
          <div className="relative">
            <ProjectMenu project={project} onSaved={onChanged} onDeleted={onChanged} />
          </div>
        </div>
        {plansLoading && <Skeleton className="h-5 w-32 rounded-full" />}
        {plans && <PlanStates plans={plans} />}
        <span aria-hidden className="mt-auto flex items-center gap-1.5 text-sm font-medium">
          {en.projects.openProject}
          <ArrowRight className="size-4" />
        </span>
      </div>
      {(project.actions.includes("share_link") || hasPeoplePage(project)) && (
        <div className="relative flex flex-wrap gap-2 border-t border-border p-3">
          {project.actions.includes("share_link") && <ShareButton project={project} />}
          {hasPeoplePage(project) && (
            <Button
              variant="ghost"
              className={PILL}
              nativeButton={false}
              render={<Link href={`/projects/${project.id}/people`} />}
            >
              <UsersRound />
              {t.peopleAndAccess}
            </Button>
          )}
        </div>
      )}
    </article>
  );
}
