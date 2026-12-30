import { Suspense } from "react";
import { ApprovalsScreen } from "@/features/auth/approvals-screen";
import Loading from "./loading";

export const metadata = { title: "Approvals - Room Tour 3D" };

// The page and the filters are in the address (useSearchParams), which needs a Suspense boundary.
export default function Page() {
  return (
    <Suspense fallback={<Loading />}>
      <ApprovalsScreen />
    </Suspense>
  );
}
