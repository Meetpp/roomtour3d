import { Suspense } from "react";
import { ImagesScreen } from "@/features/F10/images-screen";
import Loading from "./loading";

export const metadata = { title: "Images and clips - Room Tour 3D" };

// The page of the list is in the address (useSearchParams), which needs a Suspense boundary.
export default function Page() {
  return (
    <Suspense fallback={<Loading />}>
      <ImagesScreen />
    </Suspense>
  );
}
