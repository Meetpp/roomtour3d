import { SignupScreen } from "@/features/auth/signup-screen";
import { listed } from "@/lib/seo";

export const metadata = {
  title: "Create an account - Room Tour 3D",
  description: "Create a Room Tour 3D account for yourself or your business. Upload your first floor plan and turn it into a 3D home.",
  ...listed("/signup"),
};

export default function Page() {
  return <SignupScreen />;
}
