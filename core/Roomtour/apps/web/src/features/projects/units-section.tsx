"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { Box, DoorOpen, FileCheck, FlipHorizontal2, Pencil, Plus, Tag, Trash2 } from "lucide-react";
import { deleteUnit, getProjectUnits, type ProjectUnits, type ProjectWithPlans, type Unit } from "@/api";
import { Choice } from "@/components/choice";
import { notify } from "@/components/notify";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { LoadError, PILL, Rows, useLoad } from "@/features/F19/parts";
import { AddPlanButton } from "@/features/architect-panel/add-plan";
import { formatPrice } from "@/features/architect-panel/settings";
import { en } from "@/i18n/en";
import { DeleteDialog } from "./delete-dialog";
import { PriceDialog, UnitDialog } from "./unit-dialogs";

const u = en.units;
/** A building can have 720 units, so the browser draws one page of them. */
const PAGE = 24;
const ALL = "all";

type Task = { kind: "edit" | "price" | "delete"; unit: Unit } | { kind: "priceAll" };

/** The units of a project. It loads on its own, so an error here never hides the plans. */
export function UnitsSection({ project }: { project: ProjectWithPlans }) {
  const { data, setData, error, reload } = useLoad(() => getProjectUnits(project.id));
  const [task, setTask] = useState<Task | null>(null);
  const canEdit = project.actions.includes("edit_plan");
  const canPrice = project.actions.includes("set_access_and_price");
  const details = data?.details;
  const close = () => setTask(null);
  const keep = (next: ProjectUnits) => {
    setData(next);
    notify.success(u.saved);
  };

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <h2 className="text-xl">{u.title}</h2>
          {details && (
            <p className="text-sm text-muted-foreground">
              {[u.types[details.propertyType], u.levels[details.level], u.floors(details.floors)].join(" · ")}
            </p>
          )}
        </div>
        {canPrice && !!data?.units.length && (
          <Button variant="outline" className={PILL} onClick={() => setTask({ kind: "priceAll" })}>
            <Tag />
            {u.priceAll}
          </Button>
        )}
      </div>

      {!data && (error ? <LoadError text={error} retry={reload} /> : <Rows count={2} />)}
      {data && !data.units.length && (
        <Empty className="panel">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <DoorOpen />
            </EmptyMedia>
            <EmptyTitle>{u.none}</EmptyTitle>
            <EmptyDescription>{u.noneText}</EmptyDescription>
          </EmptyHeader>
          {canEdit && project.plans.length > 0 && (
            <EmptyContent>
              <AddPlanButton
                variant="secondary"
                className={PILL}
                projectId={project.id}
                projectName={project.name}
              >
                <Plus />
                {en.projects.addPlan}
              </AddPlanButton>
            </EmptyContent>
          )}
        </Empty>
      )}
      {!!data?.units.length && (
        <UnitList
          units={data.units}
          isReady={(id) => project.plans.some((plan) => plan.id === id && plan.status === "ready")}
          canEdit={canEdit}
          canPrice={canPrice}
          onTask={setTask}
        />
      )}

      {task?.kind === "edit" && (
        <UnitDialog projectId={project.id} unit={task.unit} floors={details?.floors} onClose={close} onSaved={keep} />
      )}
      {(task?.kind === "price" || task?.kind === "priceAll") && data && (
        <PriceDialog
          projectId={project.id}
          unit={task.kind === "price" ? task.unit : undefined}
          units={data.units}
          onClose={close}
          onSaved={keep}
        />
      )}
      {task?.kind === "delete" && (
        <DeleteDialog
          open
          title={u.deleteTitle(task.unit.number)}
          text={u.deleteText}
          onOpenChange={(open) => !open && close()}
          onDelete={async () => {
            setData(await deleteUnit(project.id, task.unit.id));
            notify.success(u.deleted);
          }}
        />
      )}
    </section>
  );
}

function UnitList({
  units,
  isReady,
  canEdit,
  canPrice,
  onTask,
}: {
  units: Unit[];
  isReady: (planId: string) => boolean;
  canEdit: boolean;
  canPrice: boolean;
  onTask: (task: Task) => void;
}) {
  const [chosenFloor, setFloor] = useState(ALL);
  const [wantedPage, setPage] = useState(1);
  const sorted = useMemo(
    () =>
      [...units].sort(
        (a, b) => a.floor - b.floor || a.number.localeCompare(b.number, "en", { numeric: true })
      ),
    [units]
  );
  const floors = [...new Set(sorted.map((unit) => unit.floor))];
  // The last unit of a floor can be deleted or moved. Then the list shows all floors again.
  const floor = floors.some((one) => String(one) === chosenFloor) ? chosenFloor : ALL;
  const found = floor === ALL ? sorted : sorted.filter((unit) => String(unit.floor) === floor);
  const last = Math.ceil(found.length / PAGE);
  const page = Math.min(wantedPage, last);
  const from = (page - 1) * PAGE;
  const shown = found.slice(from, from + PAGE);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground" aria-live="polite">
          {en.pager.shown(from + 1, from + shown.length, found.length)}
        </p>
        {floors.length > 1 && (
          <Choice
            aria-label={u.chooseFloor}
            value={floor}
            onValue={(next) => {
              setFloor(next);
              setPage(1);
            }}
            options={[
              { value: ALL, label: u.allFloors },
              ...floors.map((one) => ({ value: String(one), label: u.floor(one) })),
            ]}
            className="w-auto rounded-full pl-4"
          />
        )}
      </div>
      <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {shown.map((unit) => (
          <li key={unit.id} className="panel flex flex-col gap-3 p-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <h3 className="text-base break-words">{u.unit(unit.number)}</h3>
                <p className="text-sm text-muted-foreground">{u.floor(unit.floor)}</p>
              </div>
              <div className="flex flex-wrap gap-1">
                {unit.booking && (
                  <Badge className={unit.booking === "confirmed" ? "bg-success/15 text-success" : "bg-warning/15 text-warning"}>
                    <FileCheck aria-hidden />
                    {u.booking[unit.booking]}
                  </Badge>
                )}
                {unit.mirrored && (
                  <Badge variant="secondary">
                    <FlipHorizontal2 aria-hidden />
                    {u.mirrored}
                  </Badge>
                )}
              </div>
            </div>
            <p className={unit.price === null ? "text-sm text-muted-foreground" : "text-sm font-medium"}>
              {unit.price === null ? u.noPrice : formatPrice(unit.price, unit.currency ?? "").trim()}
            </p>
            <div className="mt-auto flex flex-wrap items-center gap-1">
              {unit.planId && isReady(unit.planId) && (
                <Button
                  variant="secondary"
                  className={PILL}
                  nativeButton={false}
                  render={
                    <Link
                      href={`/view?plan=${encodeURIComponent(unit.planId)}`}
                      aria-label={`${en.projects.openView}: ${u.unit(unit.number)}`}
                    />
                  }
                >
                  <Box />
                  {en.projects.openView}
                </Button>
              )}
              {canPrice && (
                <IconButton label={u.setPrice} unit={unit} onClick={() => onTask({ kind: "price", unit })}>
                  <Tag />
                </IconButton>
              )}
              {/* The server refuses both for a unit with a booking record. */}
              {canEdit && !unit.booking && (
                <>
                  <IconButton label={en.projects.edit} unit={unit} onClick={() => onTask({ kind: "edit", unit })}>
                    <Pencil />
                  </IconButton>
                  <IconButton
                    label={en.projects.delete}
                    unit={unit}
                    className="hover:text-destructive"
                    onClick={() => onTask({ kind: "delete", unit })}
                  >
                    <Trash2 />
                  </IconButton>
                </>
              )}
            </div>
          </li>
        ))}
      </ul>
      {last > 1 && (
        <nav aria-label={u.pages} className="flex flex-wrap items-center justify-center gap-3">
          <Button variant="outline" className={PILL} disabled={page <= 1} onClick={() => setPage(page - 1)}>
            {en.pager.previous}
          </Button>
          <span className="text-sm text-muted-foreground">{u.pageOf(page, last)}</span>
          <Button variant="outline" className={PILL} disabled={page >= last} onClick={() => setPage(page + 1)}>
            {en.pager.next}
          </Button>
        </nav>
      )}
    </div>
  );
}

function IconButton({
  label,
  unit,
  className = "",
  ...props
}: { label: string; unit: Unit } & React.ComponentProps<typeof Button>) {
  return (
    <Button
      variant="ghost"
      size="icon"
      className={`size-control rounded-full text-muted-foreground ${className}`}
      aria-label={`${label}: ${u.unit(unit.number)}`}
      title={label}
      {...props}
    />
  );
}
