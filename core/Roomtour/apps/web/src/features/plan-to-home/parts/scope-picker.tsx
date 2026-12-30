"use client";

import type { PlanScope } from "@/api";
import { cn } from "@/lib/utils";
import { SCOPES } from "../scope";

/** Unit, floor or building. The reading starts with this answer. */
export function ScopePicker({ value, disabled = false, onSelect }: {
  value: PlanScope | null;
  disabled?: boolean;
  onSelect: (scope: PlanScope) => void;
}) {
  return (
    <div className="grid animate-[var(--animate-rise)] grid-cols-1 gap-4 md:grid-cols-3">
      {SCOPES.map(({ value: scope, title, text, icon: Icon }) => (
        <button
          key={scope}
          type="button"
          disabled={disabled}
          aria-pressed={value === scope}
          onClick={() => onSelect(scope)}
          className={cn(
            "interactive panel flex items-center gap-4 p-5 text-left md:flex-col md:items-start md:gap-2 md:px-6 md:py-7",
            "focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
            "aria-pressed:bg-surface-3 disabled:opacity-50"
          )}
        >
          <span className="grid size-control shrink-0 place-items-center rounded-full bg-surface-2 text-muted-foreground md:mb-2">
            <Icon aria-hidden className="size-5" />
          </span>
          <span className="min-w-0 space-y-1">
            <span className="block text-sm font-medium">{title}</span>
            <span className="block text-sm text-muted-foreground">{text}</span>
          </span>
        </button>
      ))}
    </div>
  );
}
