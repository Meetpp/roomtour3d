"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import dynamic from "next/dynamic";
import { Suspense, useEffect, useMemo } from "react";
import { FileText } from "lucide-react";
import { confirmPlan, savePlanHome, type PlanHome } from "@/api";
import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { HomeLoading } from "@/features/F4-F8/home-screen";
import { PageSkeleton } from "@/components/page-skeleton";
import { Skeleton } from "@/components/ui/skeleton";
import type { Site } from "./parts/map/property-map";
import { PlanErrorAlert } from "./parts/plan-error";
import { Screen } from "./parts/screen";
import { withoutTerraces } from "./parts/three/building";
import { shiftOf, toHome } from "./plan-home";
import { usePlan } from "./use-plan";

const loadViewer = () => import("./plan-explorer");
const PlanCorrect = dynamic(() => import("./plan-correct").then((m) => m.PlanCorrect), { loading: () => <PageSkeleton layout="viewer" /> });
const PlanExplorer = dynamic(() => loadViewer().then((m) => m.PlanExplorer), { loading: HomeLoading });

const TITLES = { check: "Check the plan", view: "3D view", walk: "Walk inside", outside: "From outside" };

type Name = keyof typeof TITLES;

/** `?plan=<id>` in the address says which plan to open. Without it there is nothing to show. */
export function PlanScreen({ name }: { name: Name }) {
  return (
    <Suspense fallback={<Skeleton className="m-6 h-96 rounded-2xl" />}>
      <Pick name={name} />
    </Suspense>
  );
}

function Pick({ name }: { name: Name }) {
  const id = useSearchParams().get("plan");
  if (!id) return <NoPlan name={name} />;
  return name === "check" ? <PlanCorrect key={id} id={id} /> : <RealHome key={id} id={id} name={name} />;
}

function NoPlan({ name }: { name: Name }) {
  return (
    <Screen title={TITLES[name]} description="This page opens from one of your plans.">
      <Empty className="panel">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <FileText />
          </EmptyMedia>
          <EmptyTitle>No plan selected</EmptyTitle>
          <EmptyDescription>Open a plan from your list, and it shows here.</EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          {/* "/" is the plan list. The frame sends a role without plans to its own first page. */}
          <Button render={<Link href="/" />} nativeButton={false}>Go to your plans</Button>
        </EmptyContent>
      </Empty>
    </Screen>
  );
}

function RealHome({ id, name }: { id: string; name: Exclude<Name, "check"> }) {
  const { plan, error, saving, load: again, change } = usePlan(id);
  // The code comes at the same time as the plan, not after it.
  useEffect(() => {
    // A failed load shows when the screen itself asks for the code.
    loadViewer().catch(() => {});
    import("@/features/F4-F8/explorer").catch(() => {});
  }, []);
  const planHome = plan?.home;
  const planName = plan?.name ?? "";
  // The same home object until the plan changes, so the 3D model is not built again on each render.
  const home = useMemo(() => planHome && toHome({ id, name: planName }, planHome), [id, planName, planHome]);
  const scope = plan?.scope ?? "unit";
  const block = useMemo(() => {
    if (!planHome || scope === "unit") return null;
    const part = withoutTerraces(planHome);
    return { home: toHome({ id, name: planName }, part), shift: shiftOf(planHome, part) };
  }, [id, planName, planHome, scope]);

  if (plan?.status === "ready" && plan.home && home) {
    const site: Site = {
      address: plan.home.address,
      northDeg: plan.home.northDeg,
      saving,
      error: error?.message ?? null,
      // Each change of a home asks for a new check of the plan. The place changes no room, so we confirm it at once.
      save: plan.canEdit
        ? (values: Partial<PlanHome>) =>
            void change(async (last) => {
              await savePlanHome(last.id, { ...(last.home as PlanHome), ...values });
              return confirmPlan(last.id);
            })
        : null,
    };
    // All three pages open in the viewer of F4-F8, each in its own section.
    return (
      <PlanExplorer id={id} name={plan.name} home={plan.home} site={site} start={name} scope={scope}
        block={block?.home ?? home} shift={block?.shift} />
    );
  }
  if (!plan && !error) return <HomeLoading />;
  return (
    <Screen title={plan?.name ?? "Your home"} description="The 3D view comes after you check the plan.">
      {error ? (
        <PlanErrorAlert error={error} title="We could not open this home">
          <Button variant="outline" onClick={again}>Try again</Button>
        </PlanErrorAlert>
      ) : (
        <div className="panel flex min-h-80 flex-col items-center justify-center gap-4 p-10 text-center">
          <p className="text-sm">This plan has no 3D view yet.</p>
          <Button render={<Link href={`/check?plan=${id}`} />} nativeButton={false}>Check the plan</Button>
        </div>
      )}
    </Screen>
  );
}
