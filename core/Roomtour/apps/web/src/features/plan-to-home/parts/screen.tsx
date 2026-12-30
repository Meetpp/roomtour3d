import { Suspense, type ReactNode } from "react";
import { FlaskConical } from "lucide-react";
import { cn } from "@/lib/utils";
import { StageNav } from "./stage-nav";

/** Sample data must be labelled in the product. CLAUDE.md rule 8. */
export function SampleNotice({ children }: { children: ReactNode }) {
  return (
    <p className="flex items-center gap-2 rounded-full bg-surface-2 px-3 py-1.5 text-xs text-muted-foreground">
      <FlaskConical className="size-3.5 shrink-0" />
      {children}
    </p>
  );
}

/** Every screen in this flow uses the same frame, so the steps never move. */
export function Screen({
  title,
  description,
  actions,
  steps = true,
  children,
}: {
  title: string;
  description: string;
  actions?: ReactNode;
  /** The three steps. A role panel has its own path, so it turns them off. */
  steps?: boolean;
  children: ReactNode;
}) {
  // The steps use the full width, like the 3D view, so the size does not change between them.
  return (
    <div className={cn("flex w-full flex-1 flex-col gap-6 pt-2 pb-10", steps ? "px-4" : "mx-auto max-w-content px-6")}>
      {steps && (
        <Suspense fallback={null}>
          <StageNav />
        </Suspense>
      )}

      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl">{title}</h1>
          <p className="max-w-2xl text-sm text-muted-foreground">{description}</p>
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>

      {children}
    </div>
  );
}
