import { Suspense } from "react";
import { PlansHome } from "@/features/architect-panel/plans-home";
import { LANDING, listed } from "@/lib/seo";
import Loading from "./loading";

// Search engines and chat apps see the landing page here. FrontDoor sets the tab title of a signed-in person.
export const metadata = { ...LANDING, ...listed("/") };

// The home of the app: the create page of a role with "Plans" in its menu, and the plan list for other roles. A role without plans is sent to its first page (app-shell.tsx).
// The page and the filters are in the address (useSearchParams), which needs a Suspense boundary.
export default function HomePage() {
  return (
    <Suspense fallback={<Loading />}>
      <PlansHome />
    </Suspense>
  );
}
