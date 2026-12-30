"use client";

import { useEffect, useState } from "react";
import { Moon, Sun } from "lucide-react";
import { useTheme } from "next-themes";
import { rippleTheme } from "@/components/theme-ripple";
import { cn } from "@/lib/utils";

/** Dark is the design. Light is a correct counterpart, offered here. */
export function ThemeToggle() {
  const { resolvedTheme, setTheme } = useTheme();
  const [mounted, setMounted] = useState(false);

  // The theme is only known in the browser, so render the icon after mount.
  useEffect(() => setMounted(true), []);

  const isDark = resolvedTheme === "dark";

  return (
    <button
      type="button"
      aria-label="Switch between light and dark"
      onClick={(event) => {
        const next = isDark ? "light" : "dark";
        rippleTheme(event.currentTarget, next, () => setTheme(next));
      }}
      className={cn(
        "grid size-control shrink-0 place-items-center rounded-full transition-colors",
        "text-muted-foreground hover:bg-surface-hover hover:text-foreground",
        "focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
      )}
    >
      {mounted && isDark ? <Sun className="size-5" /> : <Moon className="size-5" />}
    </button>
  );
}
