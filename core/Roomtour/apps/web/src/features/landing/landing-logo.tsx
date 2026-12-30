import { Logo, LogoName } from "@/components/shell/logo";

/** The logo of components/shell/logo.tsx, in the larger size of the landing page. */
export function LandingLogo() {
  return (
    <span className="flex items-center gap-2.5">
      <Logo className="h-10 sm:h-12" />
      <LogoName className="h-5 sm:h-6" />
    </span>
  );
}
