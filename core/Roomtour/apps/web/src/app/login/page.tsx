import { LoginScreen } from "@/features/auth/login-screen";
import { listed } from "@/lib/seo";

export const metadata = {
  title: "Sign in - Room Tour 3D",
  description: "Sign in to Room Tour 3D to open your floor plans and 3D homes.",
  ...listed("/login"),
};

export default function Page() {
  return <LoginScreen />;
}
