import { Suspense } from "react";
import { ActivityScreen } from "@/features/F13/activity-screen";
import { t } from "@/messages";
import Loading from "./loading";

export const metadata = { title: "My results - Room Tour 3D" };

// The filters are in the address (useSearchParams), which needs a Suspense boundary.
export default function Page() {
  return (
    <Suspense fallback={<Loading />}>
      <ActivityScreen title={t("activity.title.mine")} />
    </Suspense>
  );
}
