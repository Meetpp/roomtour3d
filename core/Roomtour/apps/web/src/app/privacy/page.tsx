import { PolicyScreen } from "@/features/F23/policy-screen";
import { listed } from "@/lib/seo";

export const metadata = {
  title: "Privacy - Room Tour 3D",
  description: "How Room Tour 3D collects, uses and protects your personal data.",
  ...listed("/privacy"),
};

export default function Page() {
  return <PolicyScreen />;
}
