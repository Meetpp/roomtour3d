import { cn } from "@/lib/utils";
import { Skeleton } from "@/components/ui/skeleton";
import { en } from "@/i18n/en";

/**
 * The shape of a page while it loads, for a route's loading.tsx. Pick the layout that looks
 * like the page, so nothing jumps when the content arrives. CLAUDE.md, "Loading files".
 *
 * list: a heading and rows. cards: a heading and a grid. detail: two panels.
 * projects: a heading and a grid of tall cards with a picture.
 * form: a narrow column of fields. viewer: a large drawing with a side panel.
 * create: the start page of an architect, a bar in the middle with the plans under it.
 * status: a centred mark and heading over one panel.
 * auth: the sign-in screens, which have no frame.
 */
export type PageLayout = "list" | "cards" | "projects" | "detail" | "form" | "viewer" | "create" | "status" | "auth";

const rows = (count: number, className: string) =>
  Array.from({ length: count }, (_, i) => <Skeleton key={i} className={className} />);

const fields = (count: number) =>
  Array.from({ length: count }, (_, i) => (
    <div key={i} className="space-y-2">
      <Skeleton className="h-4 w-24" />
      <Skeleton className="h-11 w-full rounded-lg" />
    </div>
  ));

const BODY: Record<Exclude<PageLayout, "viewer" | "create" | "status" | "auth">, React.ReactNode> = {
  list: <div className="space-y-2">{rows(5, "h-14 w-full rounded-2xl")}</div>,
  cards: <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{rows(6, "h-44 rounded-2xl")}</div>,
  projects: <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">{rows(3, "h-80 rounded-2xl")}</div>,
  detail: <div className="grid gap-6 lg:grid-cols-2">{rows(2, "h-80 rounded-2xl")}</div>,
  form: <div className="max-w-md space-y-4">{fields(4)}<Skeleton className="h-11 w-full rounded-full" /></div>,
};

export function PageSkeleton({ layout, wide }: { layout: PageLayout; wide?: boolean }) {
  if (layout === "auth") {
    return (
      <div role="status" aria-label={en.auth.loading} className="mx-auto grid w-full max-w-content grow gap-4 p-4 lg:grid-cols-2">
        <Skeleton className="hidden min-h-96 rounded-3xl lg:block" />
        <div className="m-auto w-full max-w-sm space-y-6 py-8">
          <Skeleton className="h-7 w-32" />
          <Skeleton className="h-9 w-64" />
          {fields(2)}
          <Skeleton className="h-12 w-full rounded-full" />
        </div>
      </div>
    );
  }
  if (layout === "status") {
    return (
      <div role="status" aria-label={en.auth.loading} className="mx-auto flex w-full max-w-xl flex-1 flex-col justify-center-safe gap-6 px-4 py-8 sm:px-6">
        <div className="flex flex-col items-center gap-4">
          <Skeleton className="size-16 rounded-full" />
          <Skeleton className="h-9 w-64" />
          <Skeleton className="h-10 w-full max-w-md" />
        </div>
        <Skeleton className="h-72 rounded-2xl" />
        <Skeleton className="mx-auto h-10 w-56 rounded-full" />
      </div>
    );
  }
  if (layout === "viewer") {
    return (
      <div role="status" aria-label={en.auth.loading} className="flex flex-1 flex-col gap-4 px-4 pb-4 lg:flex-row">
        <Skeleton className="min-h-96 flex-1 rounded-2xl" />
        <Skeleton className="h-48 rounded-2xl lg:h-auto lg:w-80" />
      </div>
    );
  }
  if (layout === "create") {
    return (
      <div role="status" aria-label={en.auth.loading} className="mx-auto w-full max-w-content space-y-12 px-4 pt-16 pb-16 sm:px-6 sm:pt-24">
        <div className="flex flex-col items-center gap-8">
          <Skeleton className="h-10 w-full max-w-sm" />
          <Skeleton className="h-16 w-full max-w-2xl rounded-3xl" />
        </div>
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{rows(3, "h-80 rounded-2xl")}</div>
      </div>
    );
  }
  return (
    <div role="status" aria-label={en.auth.loading} className={cn("w-full space-y-6 pt-2 pb-10", wide ? "px-4" : "mx-auto max-w-content px-6")}>
      <div className="space-y-2">
        <Skeleton className="h-8 w-56" />
        <Skeleton className="h-4 w-full max-w-md" />
      </div>
      {BODY[layout]}
    </div>
  );
}
