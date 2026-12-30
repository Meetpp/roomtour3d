import { Suspense } from "react";
import { TeamScreen } from "@/features/F19/team-screen";
import Loading from "./loading";

export const metadata = { title: "Team - Room Tour 3D" };

// The page and the filters are in the address (useSearchParams), which needs a Suspense boundary.
export default function Page() {
  return (
    <Suspense fallback={<Loading />}>
      <TeamScreen />
    </Suspense>
  );
}
