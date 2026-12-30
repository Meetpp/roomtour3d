import type { ComponentType, ReactNode } from "react";
import { cn } from "@/lib/utils";

type Icon = ComponentType<{ className?: string }>;

/**
 * The header of a page: icon, title and text on the left, the filters and the action on the
 * right, and a line below. No box. `count` is the number of rows in the list, once it is known.
 */
export function IconHeading({ icon: Icon, title, count, text, filters, action }: {
  icon: Icon;
  title: string;
  count?: number;
  text?: ReactNode;
  /** The parts of header-filters.tsx. Below the title until there is space beside it. */
  filters?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <header className="@container border-b border-border pb-5">
      <div className={cn("flex gap-4", filters ? "flex-col @4xl:flex-row @4xl:items-center @4xl:justify-between" : "flex-wrap items-center justify-between")}>
        <div className="flex min-w-0 items-center gap-4">
          <span aria-hidden className="grid size-14 shrink-0 place-items-center rounded-2xl bg-accent-muted text-accent">
            <Icon className="size-7" />
          </span>
          <div className="min-w-0">
            <div className="flex items-center gap-3">
              <h1 className="min-w-0 text-3xl break-words">{title}</h1>
              {count !== undefined && (
                <span className="rounded-full bg-accent-muted px-3 py-0.5 text-sm font-medium text-accent tabular-nums">{count}</span>
              )}
            </div>
            {text && <p className="text-sm break-words text-muted-foreground">{text}</p>}
          </div>
        </div>
        {filters ? (
          <div className="flex flex-wrap items-center gap-2 @4xl:shrink-0 @4xl:flex-nowrap">
            {filters}
            {action}
          </div>
        ) : (
          action
        )}
      </div>
    </header>
  );
}

/** The round icon beside a row or a small title. */
export function IconDot({ icon: Icon }: { icon: Icon }) {
  return (
    <span aria-hidden className="grid size-control shrink-0 place-items-center rounded-full bg-surface-2">
      <Icon className="size-5" />
    </span>
  );
}

/** The first letters of a person, beside the full name. */
export function InitialsDot({ name }: { name: string }) {
  const words = name.trim().split(/\s+/);
  const letters = [words[0], words.length > 1 ? words[words.length - 1] : ""].map((word) => [...word][0] ?? "").join("");
  return (
    <span aria-hidden className="grid size-control shrink-0 place-items-center rounded-full bg-surface-3 text-sm font-medium uppercase">
      {letters}
    </span>
  );
}
