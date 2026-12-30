"use client";

import { useEffect, useState } from "react";
import { ArrowRight, Search } from "lucide-react";
import { screenText } from "@/i18n/screen-text";
import { cn } from "@/lib/utils";

/** The questions of a person who has only a floor plan. The tour below answers each of them. */
const QUESTIONS = [
  "Does my bedroom get the sun?",
  "How big is the living room?",
  "How will it look at sunset?",
  "Can I walk in before it is built?",
];
const LAST = QUESTIONS.length - 1;
/** In the language of the person. The letters come one by one, so this cannot wait for the page. */
const question = (index: number) => screenText(QUESTIONS[index]);

/** Milliseconds: before the first letter, for one letter, to read a question, and to take one letter away. */
const START = 700;
const TYPE = 50;
const READ = 1900;
const ERASE = 22;

/**
 * Questions that type themselves in a search bar, one after another. It plays once and stops on the last one, so
 * nothing moves for ever. With reduced motion the last question is there at once.
 * Nobody types here: the whole bar is one button, and it starts the tour that answers the questions.
 */
export function TypedQuestions({ onOpen, className }: { onOpen: () => void; className?: string }) {
  const [{ index, length }, setAt] = useState({ index: 0, length: 0 });
  const done = index === LAST && length === question(LAST).length;

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const show = (index: number, length: number, erase: boolean) => {
      setAt({ index, length });
      const full = length === question(index).length;
      if (full && index === LAST) return;
      if (erase && length === 0) timer = setTimeout(show, TYPE * 4, index + 1, 1, false);
      else if (erase || full) timer = setTimeout(show, full ? READ : ERASE, index, length - 1, true);
      else timer = setTimeout(show, TYPE, index, length + 1, false);
    };
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    timer = still ? setTimeout(show, 0, LAST, question(LAST).length, false) : setTimeout(show, START, 0, 1, false);
    return () => clearTimeout(timer);
  }, []);

  return (
    <button
      type="button"
      aria-label="See the answers in the tour"
      onClick={onOpen}
      className={cn(
        "brand-card group flex h-14 w-full items-center gap-3 rounded-full pr-2 pl-5 text-left shadow-float outline-none focus-visible:ring-2 focus-visible:ring-ring short:h-12",
        className
      )}
    >
      <Search aria-hidden className="size-5 shrink-0 text-muted-foreground" />
      <span aria-hidden className="min-w-0 flex-1 truncate text-sm font-medium sm:text-base">
        {question(index).slice(0, length)}
        <span
          className={cn(
            "ml-0.5 inline-block h-[1.1em] w-0.5 translate-y-[0.2em] rounded-full bg-primary transition-opacity duration-(--duration-slow) ease-(--ease-exit)",
            done && "opacity-0"
          )}
        />
      </span>
      <span
        aria-hidden
        className="flex size-10 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground transition-transform duration-(--duration-fast) ease-(--ease-standard) group-hover:translate-x-0.5 short:size-8"
      >
        <ArrowRight className="size-4" />
      </span>
    </button>
  );
}
