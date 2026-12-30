import { Suspense } from "react";
import { BookingsScreen } from "@/features/F14/bookings-screen";
import Loading from "./loading";

export const metadata = { title: "Bookings - Room Tour 3D" };

// The page and the filters are in the address (useSearchParams), which needs a Suspense boundary.
export default function Page() {
  return (
    <Suspense fallback={<Loading />}>
      <BookingsScreen />
    </Suspense>
  );
}
