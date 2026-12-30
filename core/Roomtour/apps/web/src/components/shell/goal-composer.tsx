"use client";

import { useState } from "react";
import { ArrowRight, PanelRight, Plus, Settings2, Sparkles } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * The floating composer that sits above the canvas, modelled on Flow's
 * "Describe your goal" bar. It is the one element allowed to float over content.
 */
export function GoalComposer({
  hint = "Start from a frame, brief, or idea.",
  placeholder = "Describe your goal",
  onSubmit,
}: {
  hint?: string;
  placeholder?: string;
  onSubmit?: (value: string) => void;
}) {
  const [value, setValue] = useState("");
  const [boosted, setBoosted] = useState(true);

  function submit() {
    if (!value.trim()) return;
    onSubmit?.(value.trim());
    setValue("");
  }

  return (
    <div className="pointer-events-none sticky bottom-0 z-20 flex justify-center px-4 pb-6">
      <div className="panel-float pointer-events-auto w-full max-w-2xl overflow-hidden">
        <div className="flex items-center gap-3 px-5 pt-4 pb-2">
          <Sparkles className="size-4 shrink-0 text-foreground" />
          <p className="min-w-0 flex-1 truncate text-sm text-foreground">{hint}</p>
          <button
            type="button"
            className={cn(
              "flex shrink-0 items-center gap-2 rounded-full bg-surface-2 px-3 py-1.5",
              "text-xs text-muted-foreground transition-colors",
              "hover:bg-surface-3 hover:text-foreground",
              "focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            )}
          >
            <PanelRight className="size-3.5" />
            Use side panel
          </button>
        </div>

        <div className="flex items-center gap-2 px-3 pb-3">
          <button
            type="button"
            aria-label="Add an attachment"
            className="grid size-control shrink-0 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-surface-hover hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          >
            <Plus className="size-5" />
          </button>

          <input
            value={value}
            onChange={(event) => setValue(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault();
                submit();
              }
            }}
            placeholder={placeholder}
            aria-label={placeholder}
            className="min-w-0 flex-1 bg-transparent px-1 text-sm text-foreground outline-none placeholder:text-muted-foreground"
          />

          <button
            type="button"
            aria-label="Composer settings"
            className="grid size-control shrink-0 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-surface-hover hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          >
            <Settings2 className="size-4" />
          </button>

          <button
            type="button"
            role="switch"
            aria-checked={boosted}
            aria-label="Higher quality"
            onClick={() => setBoosted((on) => !on)}
            className={cn(
              "flex h-8 w-14 shrink-0 items-center rounded-full p-1 transition-colors",
              "focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
              boosted ? "bg-surface-3" : "bg-surface-2"
            )}
          >
            <span
              className={cn(
                "grid size-6 place-items-center rounded-full transition-transform",
                boosted
                  ? "translate-x-6 bg-foreground text-background"
                  : "translate-x-0 bg-muted-foreground text-background"
              )}
            >
              <Sparkles className="size-3.5" />
            </span>
          </button>

          <button
            type="button"
            onClick={submit}
            disabled={!value.trim()}
            aria-label="Send"
            className={cn(
              "grid size-control shrink-0 place-items-center rounded-full transition-colors",
              "focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
              value.trim()
                ? "bg-primary text-primary-foreground hover:opacity-90"
                : "text-muted-foreground hover:bg-surface-hover"
            )}
          >
            <ArrowRight className="size-5" />
          </button>
        </div>
      </div>
    </div>
  );
}
