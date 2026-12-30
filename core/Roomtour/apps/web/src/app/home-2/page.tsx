import { LandingScreen } from "@/features/landing/landing-screen";
import { LANDING } from "@/lib/seo";

// A copy of "/", so search engines list only "/".
export const metadata = LANDING;

export default function Page() {
  return <LandingScreen />;
}
