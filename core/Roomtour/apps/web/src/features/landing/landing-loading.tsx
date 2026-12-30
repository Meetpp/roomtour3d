import { Spinner } from "@/components/ui/spinner";

/** What a visitor sees until the house is drawn. The page and its loading.tsx both use it. */
export function LandingLoading() {
  return (
    <p role="status" className="absolute inset-0 flex items-center justify-center gap-3 text-base text-muted-foreground">
      <Spinner aria-hidden className="size-6" /> Building the sample home
    </p>
  );
}
