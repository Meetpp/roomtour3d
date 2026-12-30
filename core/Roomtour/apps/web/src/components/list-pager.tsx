"use client";

import type { MouseEvent } from "react";
import { Choice } from "@/components/choice";
import {
  Pagination,
  PaginationContent,
  PaginationEllipsis,
  PaginationItem,
  PaginationLink,
  PaginationNext,
  PaginationPrevious,
} from "@/components/ui/pagination";
import { en } from "@/i18n/en";
import { cn } from "@/lib/utils";

const t = en.pager;

/** 1 … 4 5 6 … 12: the first, the last, and the pages next to this one. */
function pagesAround(page: number, last: number): (number | "gap")[] {
  const wanted = new Set([1, last, page - 1, page, page + 1].filter((n) => n >= 1 && n <= last));
  const sorted = [...wanted].sort((a, b) => a - b);
  return sorted.flatMap((n, i) => (i > 0 && n - sorted[i - 1] > 1 ? ["gap" as const, n] : [n]));
}

/**
 * The pager under a list. The page is in the address (useListParams), so each page is a real
 * link that a person can open in a new tab. It shows nothing when everything fits on one page.
 */
export function ListPager({
  list: { page, size, sizes, hrefOf, toPage: onPage, set },
  total,
  className,
}: {
  /** What useListParams() gives. */
  list: {
    page: number;
    size: number;
    sizes: number[];
    hrefOf: (page: number) => string;
    toPage: (page: number) => void;
    set: (change: { size: number }) => void;
  };
  total: number;
  className?: string;
}) {
  const onSize = (value: number) => set({ size: value });
  const last = Math.max(1, Math.ceil(total / size));
  if (total <= sizes[0]) return null;
  const first = Math.min(total, (page - 1) * size + 1);
  const end = Math.min(total, page * size);

  const go = (target: number) => (event: MouseEvent) => {
    // A click with a key held opens a new tab, as with any link.
    if (event.metaKey || event.ctrlKey || event.shiftKey) return;
    event.preventDefault();
    if (target >= 1 && target <= last && target !== page) onPage(target);
  };
  const off = "pointer-events-none opacity-50";

  return (
    <div className={cn("flex flex-wrap items-center justify-between gap-3", className)}>
      <p className="text-sm text-muted-foreground" aria-live="polite">
        {t.shown(first, end, total)}
      </p>
      <Pagination aria-label={t.label} className="mx-0 w-auto">
        <PaginationContent className="flex-wrap gap-1">
          <PaginationItem>
            <PaginationPrevious
              text={t.previous}
              href={hrefOf(page - 1)}
              aria-disabled={page <= 1}
              tabIndex={page <= 1 ? -1 : undefined}
              className={cn("h-10 rounded-full", page <= 1 && off)}
              onClick={go(page - 1)}
            />
          </PaginationItem>
          {pagesAround(page, last).map((item, index) =>
            item === "gap" ? (
              <PaginationItem key={`gap-${index}`} className="max-sm:hidden">
                <PaginationEllipsis />
              </PaginationItem>
            ) : (
              <PaginationItem key={item} className={cn(item !== page && "max-sm:hidden")}>
                <PaginationLink
                  href={hrefOf(item)}
                  isActive={item === page}
                  aria-label={t.page(item)}
                  className="size-10 rounded-full"
                  onClick={go(item)}
                >
                  {item}
                </PaginationLink>
              </PaginationItem>
            )
          )}
          <PaginationItem>
            <PaginationNext
              text={t.next}
              href={hrefOf(page + 1)}
              aria-disabled={page >= last}
              tabIndex={page >= last ? -1 : undefined}
              className={cn("h-10 rounded-full", page >= last && off)}
              onClick={go(page + 1)}
            />
          </PaginationItem>
        </PaginationContent>
      </Pagination>
      <Choice
        aria-label={t.perPage}
        value={String(size)}
        onValue={(value) => onSize(Number(value))}
        options={sizes.map((option) => ({ value: String(option), label: String(option) }))}
        className="w-auto rounded-full pl-4"
      />
    </div>
  );
}
