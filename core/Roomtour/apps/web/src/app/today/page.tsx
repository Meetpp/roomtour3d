import { TodayScreen } from "@/features/today/today-screen";

export const metadata = { title: "Overview - Room Tour 3D" };

// The sign-in check hides the page until it knows the person, so Next.js cannot test this.
export const instant = false;

export default function Page() {
  return <TodayScreen />;
}
