import { Suspense } from "react";
import { BusinessScreen } from "@/features/F19/business-screen";

export const metadata = { title: "Business - Room Tour 3D" };

export default function Page() {
  return (
    <Suspense>
      <BusinessScreen />
    </Suspense>
  );
}
