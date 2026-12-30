import { Suspense } from "react";
import { PeopleScreen } from "@/features/F19/people-screen";

export const metadata = { title: "People and access - Room Tour 3D" };

export default function Page() {
  return (
    <Suspense>
      <PeopleScreen />
    </Suspense>
  );
}
