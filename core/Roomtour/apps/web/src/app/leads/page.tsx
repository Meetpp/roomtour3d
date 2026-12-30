import { Suspense } from "react";
import { LeadsScreen } from "@/features/F20/leads-screen";
import Loading from "./loading";

export const metadata = { title: "Leads - Room Tour 3D" };

// The page and the filters are in the address (useSearchParams), which needs a Suspense boundary.
export default function Page() {
  return (
    <Suspense fallback={<Loading />}>
      <LeadsScreen />
    </Suspense>
  );
}
