import { Building, DoorOpen, Layers, type LucideIcon } from "lucide-react";
import type { PlanScope, PlanSummary } from "@/api";
import { en } from "@/i18n/en";

/** What a person can ask for. The reading looks only for this. */
export const SCOPES: { value: PlanScope; title: string; text: string; icon: LucideIcon }[] = [
  { value: "unit", icon: DoorOpen, ...en.planScope.unit },
  { value: "floor", icon: Layers, ...en.planScope.floor },
  { value: "building", icon: Building, ...en.planScope.building },
];

/** Where a plan opens: the check until it is ready, then its 3D. A building shows from outside. */
export function planHref(plan: Pick<PlanSummary, "id" | "status" | "scope">): string {
  const page = plan.status !== "ready" ? "check" : plan.scope === "building" ? "outside" : "view";
  return `/${page}?plan=${encodeURIComponent(plan.id)}`;
}
