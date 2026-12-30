"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, ArrowRight, Download, RotateCcw } from "lucide-react";
import {
  confirmPlan, planOriginalUrl, readPlan, readScope, savePlanHome, setKnownSize, setRoomSize,
  type Plan, type PlanHome,
} from "@/api";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { CreditNote } from "@/features/F22/credit-note";
import { en } from "@/i18n/en";
import { AddPlanButton } from "@/features/architect-panel/add-plan";
import { AddRoom } from "./parts/add-room";
import { FloorPlan } from "./parts/floor-plan";
import { HomeFacts } from "./parts/home-facts";
import { KnownSize } from "./parts/known-size";
import { PlanErrorAlert } from "./parts/plan-error";
import { PlanPage } from "./parts/plan-page";
import { ReadingState } from "./parts/reading-state";
import { RoomList } from "./parts/room-list";
import { RoomEditor } from "./parts/room-editor";
import { ScopePicker } from "./parts/scope-picker";
import { Screen } from "./parts/screen";
import { UnitQuestions, useUnitQuestions } from "./parts/unit-questions";
import { toHome } from "./plan-home";
import { planHref, SCOPES } from "./scope";
import { usePlan } from "./use-plan";

const t = en.planScope;
const n = en.planNoRooms;
const c = en.planCheck;

/** The check of a real plan: select a unit, a floor or a building, wait, select one plan, correct the values, create the 3D view. */
export function PlanCorrect({ id }: { id: string }) {
  const { plan, error, saving, load, change } = usePlan(id);
  const [picking, setPicking] = useState(false);
  const problem = error && (
    <PlanErrorAlert error={error} title="That did not work">
      <Button variant="outline" onClick={load}>Try again</Button>
    </PlanErrorAlert>
  );

  if (!plan) {
    return (
      <Screen title="Check the plan" description="We open your plan.">
        {problem ?? <Skeleton className="h-96 w-full rounded-2xl" />}
      </Screen>
    );
  }
  if (plan.status === "reading") {
    return (
      <Screen title={plan.name} description={"You can leave this page. The reading continues, and the plan waits in your list on Plans."}>
        {problem}
        <ReadingState />
      </Screen>
    );
  }
  const onChange = plan.canEdit ? () => setPicking(true) : undefined;
  // A plan from before this question has a home and no scope. It stays as it is.
  if (picking || (!plan.scope && !plan.home && plan.status !== "failed")) {
    return (
      <Screen
        title={t.title}
        description={picking && plan.home ? t.again : t.description(plan.name)}
        actions={picking && <Button variant="outline" className="h-10" onClick={() => setPicking(false)}>{t.keep}</Button>}
      >
        {problem}
        {plan.canEdit ? (
          <CreditNote action="read_plan" reference={plan.id} />
        ) : (
          <p className="text-sm text-muted-foreground">{t.onlyOwner}</p>
        )}
        <ScopePicker
          value={plan.scope}
          disabled={saving || !plan.canEdit}
          onSelect={async (scope) => {
            if (await change((last) => readScope(last.id, scope))) setPicking(false);
          }}
        />
      </Screen>
    );
  }
  if (plan.status === "failed") {
    return (
      <Screen title={plan.name} description="The reading of this plan failed.">
        {plan.canEdit && <CreditNote action="read_plan" reference={plan.id} />}
        <PlanErrorAlert error={error ?? { message: plan.message ?? "The reading failed.", signIn: false }} title="Failed">
          <div className="flex flex-wrap gap-2">
            {plan.canEdit && (
              <Button variant="outline" disabled={saving} onClick={() => change((last) => readPlan(last.id))}>
                <RotateCcw className="size-4" />
                Try again
              </Button>
            )}
            <ScopeButton plan={plan} disabled={saving} onChange={onChange} />
            <AddPlanButton variant="outline" projectId={plan.projectId}>Add a different file</AddPlanButton>
          </div>
        </PlanErrorAlert>
      </Screen>
    );
  }
  if (!plan.home || plan.choice === null) {
    const scope = plan.scope ?? "unit";
    const missing = isMissing(plan, plan.choices);
    return (
      <Screen
        title={t.select(plan.choices.length, missing ? "plans" : t.many[scope])}
        description={missing ? t.missing[scope] : t.selectText[scope](plan.name)}
        actions={<ScopeButton plan={plan} disabled={saving} onChange={onChange} />}
      >
        {problem}
        <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {plan.choices.map((choice, index) => (
            <li key={index}>
              <button
                type="button"
                disabled={saving || !plan.canEdit}
                onClick={() => change((last) => readPlan(last.id, index))}
                className="interactive panel flex h-full w-full flex-col overflow-hidden text-left focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              >
                <span className="flex h-56 w-full items-center overflow-hidden bg-surface-2 p-3 [container-type:size]">
                  <PlanPage plan={plan} choice={choice} contain />
                </span>
                <span className="block space-y-0.5 border-t border-border px-4 py-3">
                  <span className="block text-sm font-medium">{choice.label}</span>
                  <span className="block text-xs text-muted-foreground">Page {choice.page}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      </Screen>
    );
  }
  return (
    <Values plan={plan} home={plan.home} choice={plan.choice} saving={saving} error={error?.message ?? null} change={change} onChange={onChange}>
      {problem}
    </Values>
  );
}

/** True when the file has no plan of the selected scope, so it shows what it has. */
const isMissing = (plan: Plan, choices: Plan["choices"]) =>
  plan.scope !== null && choices.length > 0 &&
  choices.every(({ kind }) => kind !== null && kind !== (plan.scope === "unit" ? "unit" : "floor"));

/** Says what the person selected, and opens the question again. */
function ScopeButton({ plan, disabled, onChange }: { plan: Plan; disabled: boolean; onChange?: () => void }) {
  const scope = SCOPES.find(({ value }) => value === plan.scope);
  if (!scope || !onChange) return null;
  return (
    <Button variant="outline" className="h-10" disabled={disabled} aria-label={t.changeLabel(scope.title)} onClick={onChange}>
      <scope.icon className="size-4" />
      {scope.title}
      <span className="text-muted-foreground">{t.change}</span>
    </Button>
  );
}

function Values({ plan, home, choice, saving, error, change, onChange, children }: {
  plan: Plan;
  home: PlanHome;
  choice: number;
  saving: boolean;
  error: string | null;
  change: ReturnType<typeof usePlan>["change"];
  onChange?: () => void;
  children: React.ReactNode;
}) {
  const router = useRouter();
  // The first room that needs a look is open, so a person sees at once what they can correct.
  const [selected, setSelected] = useState<string | null>(() => (home.rooms.find((room) => room.note) ?? home.rooms[0])?.id ?? null);
  const disabled = !plan.canEdit;
  const blocks = plan.needs.filter((need) => need.blocks);
  const wishes = plan.needs.filter((need) => !need.blocks);
  const look = home.rooms.filter((room) => room.note);
  const noRooms = home.rooms.length === 0;

  const onHome = (edit: (home: PlanHome) => PlanHome) =>
    void change((last) => savePlanHome(last.id, edit(last.home as PlanHome)));

  const units = useUnitQuestions(plan, home);

  async function create() {
    // A plan that is ready opens at once, except when the person answers the questions now.
    const makesUnits = plan.status !== "ready" || units.touched;
    if (makesUnits && !units.check()) return;
    const done = plan.status === "ready" ? plan : await change((last) => confirmPlan(last.id));
    if (!done || (makesUnits && !(await units.save()))) return;
    router.push(planHref(done));
  }

  // With no rooms there is nothing to create. "Read again" is then the main action.
  const createButton = !noRooms && (
    <Button disabled={saving || units.busy || blocks.length > 0 || (disabled && plan.status !== "ready")} onClick={create}>
      {plan.status === "ready" ? "Open the 3D view" : "Create 3D view"}
      <ArrowRight className="size-4" />
    </Button>
  );

  // A floor and a building can keep the guess, so the wall length comes last.
  const many = plan.scope === "building" || plan.scope === "floor";
  const wallLength = !home.sizesKnown && home.rooms.length > 0 && (
    <KnownSize
      home={home}
      roomId={selected}
      disabled={disabled}
      saving={saving}
      onRoom={setSelected}
      onSave={(roomId, wall, metres) => change((last) => setKnownSize(last.id, roomId, wall, metres))}
    />
  );
  const missing = isMissing(plan, plan.choices.slice(choice, choice + 1));

  return (
    <Screen
      title="Check what we read"
      description={`${plan.choices[choice]?.label ?? plan.name}. Compare the values with the original and correct what is wrong. The original file never changes.`}
      actions={
        <>
          <span role="status" className="text-sm text-muted-foreground">{saving ? "Saving" : "All changes are saved"}</span>
          <ScopeButton plan={plan} disabled={saving} onChange={onChange} />
          {createButton}
        </>
      }
    >
      {children}
      {/* On its own line: a long text beside the buttons does not fit. */}
      {!noRooms && !disabled && plan.status !== "ready" && <CreditNote action="create_3d" reference={plan.id} />}
      {noRooms && (
        <div role="alert" className="flex items-start gap-3 rounded-2xl bg-warning/10 p-4 text-sm">
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" />
          <div className="min-w-0 space-y-3">
            <div className="space-y-1">
              <h2 className="text-base font-medium">{n.title}</h2>
              <p>{disabled ? t.onlyOwnerCorrects : n.text}</p>
            </div>
            <ul className="list-disc space-y-1 pl-4 text-muted-foreground">
              {n.tips.map((tip) => <li key={tip}>{tip}</li>)}
            </ul>
            {!disabled && <CreditNote action="read_plan" reference={plan.id} />}
            <div className="flex flex-wrap gap-2">
              {!disabled && (
                <Button className="h-10" disabled={saving} onClick={() => void change((last) => readPlan(last.id, choice))}>
                  <RotateCcw className="size-4" />
                  {n.again}
                </Button>
              )}
              <AddPlanButton variant="outline" className="h-10" projectId={plan.projectId}>{n.other}</AddPlanButton>
            </div>
          </div>
        </div>
      )}
      {!noRooms && (blocks.length > 0 || look.length > 0 || plan.isPhoto || disabled || missing) && (
        <div className="flex items-start gap-3 rounded-2xl bg-warning/10 p-4 text-sm">
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" />
          <div className="min-w-0 space-y-1">
            {disabled && <p>{t.onlyOwnerCorrects}</p>}
            {missing && plan.scope && <p>{t.missingOne[plan.scope]}</p>}
            {blocks.map((need) => <p key={need.code}>{need.message}</p>)}
            {plan.isPhoto && <p>Check the sizes of a photo carefully.</p>}
            {look.length > 0 && (
              <p>
                {look.length > 6
                  ? `${look.length} rooms were hard to read. Select "To look at" in the room list.`
                  : `Look at these rooms: ${look.map((room) => room.name).join(", ")}.`}
              </p>
            )}
          </div>
        </div>
      )}

      {!many && wallLength}

      {/* On a wide screen the drawing stands beside the values. On a phone the facts come first. */}
      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2 lg:grid-rows-[auto_1fr]">
        <HomeFacts home={home} scope={plan.scope ?? "unit"} disabled={disabled} saving={saving} error={error} needsFloors={units.needsFloors} onHome={onHome}>
          <UnitQuestions units={units} />
        </HomeFacts>

        <section className="panel min-w-0 overflow-hidden p-4 lg:sticky lg:top-4 lg:col-start-1 lg:row-span-2 lg:row-start-1">
          <Tabs defaultValue="original">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <TabsList className="h-10!">
                <TabsTrigger value="original" className="px-3">Original</TabsTrigger>
                <TabsTrigger value="read" className="px-3">What we read</TabsTrigger>
              </TabsList>
              <Button variant="ghost" className="h-10" render={<a href={planOriginalUrl(plan.id)} download />} nativeButton={false}>
                <Download className="size-4" />
                Original file
              </Button>
            </div>
            <TabsContent value="original" className="space-y-3 pt-3">
              {plan.choices[choice] && <PlanPage plan={plan} choice={plan.choices[choice]} whole />}
              <p className="text-sm text-muted-foreground">{c.frame}</p>
            </TabsContent>
            <TabsContent value="read" className="h-96 pt-3 sm:h-[32rem]">
              <FloorPlan home={toHome(plan, home)} selectedId={selected} onSelect={setSelected} />
            </TabsContent>
          </Tabs>
        </section>

        <RoomList
          rooms={home.rooms}
          unit={home.unit}
          selected={selected}
          onSelect={setSelected}
          editor={(room) => (
            <RoomEditor
              home={home}
              room={room}
              disabled={disabled}
              onHome={onHome}
              onSize={(size) => void change((last) => setRoomSize(last.id, room.id, size))}
            />
          )}
          canEdit={!disabled}
        >
          {!noRooms && !disabled && (
            <AddRoom
              home={home}
              disabled={saving}
              onAdd={async (next) => {
                const done = await change((last) => savePlanHome(last.id, next));
                if (done) setSelected(next.rooms[next.rooms.length - 1].id);
                return done !== null;
              }}
            />
          )}
        </RoomList>
      </div>

      {many && wallLength}
      {wishes.length > 0 && (
        <p className="text-sm text-muted-foreground">
          Still open, but not needed for the 3D view: {wishes.map((need) => need.message).join(" ")}
        </p>
      )}
      {/* The same action as at the top: the person is at the end of the check here. */}
      {createButton && <div className="flex justify-end">{createButton}</div>}
    </Screen>
  );
}
