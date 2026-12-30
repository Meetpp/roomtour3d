import { Suspense } from "react";
import { InvitationsScreen } from "@/features/invitations/invitations-screen";
import Loading from "./loading";

export const metadata = { title: "Invitations - Room Tour 3D" };

// The page and the filters are in the address (useSearchParams), which needs a Suspense boundary.
export default function Page() {
  return (
    <Suspense fallback={<Loading />}>
      <InvitationsScreen />
    </Suspense>
  );
}
