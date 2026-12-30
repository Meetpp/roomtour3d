import { ViewTransition } from "react";
import { PlanScreen } from "@/features/plan-to-home/with-plan";

export const metadata = { title: "Check the plan - Room Tour 3D" };

export default function Page() {
  return (
    // From the magic button of the home, the page rises in. Every other link opens it at once.
    <ViewTransition enter={{ magic: "magic-enter", default: "none" }} default="none">
      <PlanScreen name="check" />
    </ViewTransition>
  );
}
