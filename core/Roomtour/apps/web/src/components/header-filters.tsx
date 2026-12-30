import type { ComponentProps, ComponentType } from "react";
import { Search } from "lucide-react";
import { Choice, type ChoiceOption } from "@/components/choice";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Spinner } from "@/components/ui/spinner";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { cn } from "@/lib/utils";

// The filters in the header of a page (icon-heading.tsx). An icon stands in each one, and the
// label is there for a screen reader.

const ICON = "pointer-events-none absolute top-1/2 left-4 z-10 size-4 -translate-y-1/2 text-muted-foreground";

export function HeaderSearch({ id, label, className, ...props }: ComponentProps<typeof Input> & { id: string; label: string }) {
  return (
    <div className={cn("relative min-w-0 flex-1 @4xl:w-72 @4xl:flex-none", className)}>
      <Label htmlFor={id} className="sr-only">{label}</Label>
      <Search aria-hidden className={ICON} />
      <Input id={id} type="search" maxLength={100} className="h-control rounded-full bg-surface-1 pr-4 pl-10 dark:bg-surface-1" {...props} />
    </div>
  );
}

export function HeaderSelect({ id, label, icon: Icon, className, ...props }: {
  id: string;
  label: string;
  icon: ComponentType<{ className?: string }>;
  className?: string;
  options: ChoiceOption[];
  value: string;
  onValue: (value: string) => void;
}) {
  return (
    <div className={cn("min-w-0", className)}>
      <Choice
        id={id}
        aria-label={label}
        icon={<Icon className="size-4 text-muted-foreground" />}
        className="rounded-full bg-surface-1 pl-4 dark:bg-surface-1"
        {...props}
      />
    </div>
  );
}

/** One choice of a few, such as "7 days". `loading` is the text for a screen reader while the new numbers load. */
export function HeaderSwitch<T extends string>({ label, value, onValue, options, loading }: {
  label: string;
  value: T;
  onValue: (value: T) => void;
  options: { value: T; label: string }[];
  loading?: string;
}) {
  return (
    <ToggleGroup
      aria-label={label}
      value={[value]}
      // An empty list means the chosen one was pressed again. Keep it.
      onValueChange={([next]) => next && onValue(next as T)}
      spacing={1}
      className="rounded-full border border-border bg-surface-1 max-sm:w-full"
    >
      {options.map((option) => (
        <ToggleGroupItem
          key={option.value}
          value={option.value}
          className="relative h-control rounded-full px-4 text-muted-foreground transition-colors max-sm:flex-1 aria-pressed:bg-accent aria-pressed:text-accent-foreground"
        >
          {/* The loader takes the place of the text, so the button keeps its width. */}
          <span className={cn(loading && option.value === value && "opacity-0")}>{option.label}</span>
          {loading && option.value === value && (
            <span className="absolute inset-0 grid place-items-center">
              <Spinner aria-label={loading} />
            </span>
          )}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}
