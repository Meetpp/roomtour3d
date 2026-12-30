import { TermsScreen } from "@/features/auth/legal-screen";
import { listed } from "@/lib/seo";

export const metadata = {
  title: "Terms - Room Tour 3D",
  description: "The terms for the use of Room Tour 3D.",
  ...listed("/terms"),
};

export default function Page() {
  return <TermsScreen />;
}
