import { Suspense } from "react";
import { PricesScreen } from "@/features/F22/prices-screen";
import Loading from "./loading";

export const metadata = { title: "Payments - Room Tour 3D" };

// The sign-in check hides the page until it knows the person, so Next.js cannot test this.
export const instant = false;

// The selected side and the page are in the address (useSearchParams), which needs a Suspense boundary.
export default function Page() {
  return (
    <Suspense fallback={<Loading />}>
      <PricesScreen />
    </Suspense>
  );
}
