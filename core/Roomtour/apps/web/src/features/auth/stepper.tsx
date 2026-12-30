import { Fragment, type Ref } from "react";
import { Check } from "lucide-react";
import { en } from "@/i18n/en";
import { cn } from "@/lib/utils";

const STEPS = [1, 2] as const;
type Step = (typeof STEPS)[number];

/**
 * The two steps of a business sign-up. A finished step has a check mark and leads back to it.
 * The next step opens only with "Continue", because its fields need the first ones.
 */
export function Stepper({ step, onBack, headingRef }: { step: Step; onBack: () => void; headingRef: Ref<HTMLHeadingElement> }) {
  const t = en.auth;
  return (
    <div>
      {/* The focus comes here with each step, so a screen reader says where the person is. */}
      <h2 ref={headingRef} tabIndex={-1} className="sr-only">
        {t.stepOf(step)}: {t.stepTitles[step]}
      </h2>
      <ol className="flex items-start text-sm">
        {STEPS.map((number) => {
          const done = number < step;
          const now = number === step;
          const inside = (
            <>
              <span
                aria-hidden
                className={cn(
                  "flex size-8 shrink-0 items-center justify-center rounded-full border font-medium tabular-nums transition-colors duration-(--duration-base) ease-(--ease-standard)",
                  now && "border-accent bg-accent text-primary-foreground",
                  done && "border-accent bg-accent-muted text-accent",
                  !now && !done && "border-border text-muted-foreground"
                )}
              >
                {done ? <Check className="size-4" /> : number}
              </span>
              <span className={cn("text-center whitespace-nowrap", now ? "font-medium" : "text-muted-foreground")}>{t.stepTitles[number]}</span>
            </>
          );
          return (
            <Fragment key={number}>
              {number > 1 && (
                <li aria-hidden className="relative -mx-6 mt-3.75 h-0.5 flex-1 overflow-hidden rounded-full bg-border/40">
                  <span
                    className={cn(
                      "absolute inset-0 origin-left bg-accent transition-transform duration-(--duration-slow) ease-(--ease-emphasized)",
                      step < number && "scale-x-0"
                    )}
                  />
                </li>
              )}
              <li aria-current={now ? "step" : undefined} className="w-28 shrink-0">
                {done ? (
                  <button
                    type="button"
                    onClick={onBack}
                    className="flex w-full flex-col items-center gap-1 rounded-lg outline-none hover:text-accent focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {inside}
                  </button>
                ) : (
                  <span className="flex w-full flex-col items-center gap-1">{inside}</span>
                )}
              </li>
            </Fragment>
          );
        })}
      </ol>
    </div>
  );
}
