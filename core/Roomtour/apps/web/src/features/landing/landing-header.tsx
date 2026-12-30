import Link from "next/link";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { LandingLogo } from "./landing-logo";

const FADE = "absolute inset-0 -z-10 transition-opacity duration-(--duration-base) ease-(--ease-standard)";
const INK = "transition-colors duration-(--duration-base) ease-(--ease-standard)";

/**
 * The header lies on the scene. It has no fill, so it never covers the house.
 * `bright` follows the sky: dark logo by day, light logo at night and in rain.
 * `solid` is for the text after the tour, so no words run behind the logo.
 */
type Props = { bright: boolean; solid: boolean; onExplore: () => void; onTop: () => void };

export function LandingHeader({ bright, solid, onExplore, onTop }: Props) {
  return (
    <header className="fixed inset-x-0 top-0 z-20 flex items-center justify-between gap-4 px-4 py-4 sm:px-8 sm:py-6 short:py-3">
      <div aria-hidden className={cn(FADE, "bg-linear-to-b from-background/75 to-transparent", bright && "opacity-0")} />
      <div aria-hidden className={cn(FADE, "bg-linear-to-b from-(--brand-off-white)/75 to-transparent", !bright && "opacity-0")} />
      <div aria-hidden className={cn(FADE, "bg-(--brand-off-white) shadow-raised", !solid && "opacity-0")} />
      <Link
        href="/"
        onClick={(event) => {
          // The page is already open, so the link alone moves nothing. A new tab still works.
          if (event.metaKey || event.ctrlKey || event.shiftKey) return;
          event.preventDefault();
          onTop();
        }}
        className={cn(
          "shrink-0 rounded-lg outline-none focus-visible:ring-2",
          INK,
          bright ? "text-(--brand-charcoal) focus-visible:ring-(--brand-charcoal)" : "text-foreground focus-visible:ring-ring",
        )}
      >
        <LandingLogo />
      </Link>
      <nav aria-label="Main" className="flex items-center gap-2">
        <Button
          variant="ghost"
          className={cn("hidden h-10 rounded-full px-4 sm:inline-flex", INK, bright && "text-(--brand-charcoal)")}
          onClick={onExplore}
        >
          Experience
        </Button>
        <Button variant="outline" className="h-10 rounded-full bg-background/85 px-4 dark:bg-background/85" render={<Link href="/signup" />} nativeButton={false}>
          Upload Floor Plan
        </Button>
      </nav>
    </header>
  );
}
