"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { Check } from "lucide-react";
import { cn } from "@/lib/utils";

export const stages = [
  // Done when a plan is there. It has no page of its own.
  { href: null, label: "Upload" },
  { href: "/check", label: "Check" },
  { href: "/view", label: "3D view" },
];

/** The three steps from a file to its 3D view. A plan that is ready opens in the viewer, which has its own menu. */
export function StageNav() {
  const pathname = usePathname();
  // The steps stay on the same plan. Without one, no step opens.
  const plan = useSearchParams().get("plan");
  const current = stages.findIndex((stage) => stage.href === pathname);

  return (
    <nav aria-label="Steps" className="flex flex-wrap items-center gap-1">
      {stages.map((stage, index) => {
        const done = current > index;
        const active = current === index;
        const look = cn(
          "flex min-h-control items-center gap-2 rounded-full px-2 text-sm sm:px-3",
          "transition-colors duration-[var(--duration-fast)] ease-[var(--ease-standard)]",
          active ? "bg-accent-muted font-medium text-accent" : done ? "text-foreground" : "text-muted-foreground"
        );
        const content = (
          <>
            <span
              className={cn(
                "grid size-5 shrink-0 place-items-center rounded-full text-[11px]",
                active && "bg-primary text-primary-foreground",
                done && "bg-success text-success-foreground",
                !active && !done && "bg-surface-2 text-muted-foreground"
              )}
            >
              {done ? <Check className="size-3" /> : index + 1}
            </span>
            {/* A phone has room for the name of the current step only. */}
            <span className={cn(!active && "sr-only sm:not-sr-only")}>{stage.label}</span>
          </>
        );
        return (
          <div key={stage.label} className="flex items-center gap-1">
            {index > 0 && (
              <span
                aria-hidden
                className={cn("h-px w-2 sm:w-5", done || active ? "bg-success" : "bg-border")}
              />
            )}
            {plan && stage.href ? (
              <Link
                href={`${stage.href}?plan=${encodeURIComponent(plan)}`}
                aria-current={active ? "step" : undefined}
                className={cn(look, "focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none", !active && "hover:bg-surface-hover")}
              >
                {content}
              </Link>
            ) : (
              // The upload, or no plan yet: this step has nothing to open.
              <span aria-current={active ? "step" : undefined} aria-disabled={!done || undefined} className={look}>
                {content}
              </span>
            )}
          </div>
        );
      })}
    </nav>
  );
}
