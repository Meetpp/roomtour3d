"use client";

import { useEffect, useRef, useState, type MouseEvent } from "react";
import { format, parseISO } from "date-fns";
import { ArrowRight, History } from "lucide-react";
import type { Page, PageQuery } from "@/api";
import { cn } from "@/lib/utils";
import { t } from "@/messages";
import { en } from "@/i18n/en";
import { Button } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import {
  Pagination,
  PaginationContent,
  PaginationItem,
  PaginationNext,
  PaginationPrevious,
} from "@/components/ui/pagination";
import { Skeleton } from "@/components/ui/skeleton";
import type { useListParams } from "@/hooks/use-list-params";
import { ErrorText } from "../auth/parts";
import { errorText } from "../auth/session";

/** One edit of an admin. A label says whose value it is, if the value alone does not. */
export type PastChange = {
  id: string;
  name: string;
  changed_by: string;
  at: string;
  values: { label?: string; old: string; next: string }[];
};

/** The edits of one part of the page, some on each page. It loads again when `saves` changes. */
export function ChangeHistory<Change extends { id: string }>({
  title,
  emptyText,
  list,
  saves,
  load,
  show,
}: {
  title: string;
  emptyText: string;
  list: ReturnType<typeof useListParams>;
  saves: number;
  load: (query: PageQuery) => Promise<Page<Change>>;
  show: (change: Change) => PastChange;
}) {
  const { page, size, toPage } = list;
  const [changes, setChanges] = useState<Page<Change> | null>(null);
  const [error, setError] = useState("");
  const [tries, setTries] = useState(0);
  const move = useRef(toPage);
  useEffect(() => {
    move.current = toPage;
  });

  useEffect(() => {
    let left = false;
    load({ page, size }).then(
      (answer) => {
        if (left) return;
        const last = Math.max(1, Math.ceil(answer.total / size));
        // An old link can name a page that does not exist.
        if (page > last) return move.current(last);
        setChanges(answer);
        setError("");
      },
      (cause) => !left && setError(errorText(cause)),
    );
    return () => {
      left = true;
    };
  }, [load, page, size, saves, tries]);

  // The rows of the page before stay until the new ones arrive, so nothing jumps.
  const isOld = changes !== null && changes.page !== page;

  return (
    <section aria-labelledby="history" className="panel p-6">
      <h2 id="history" className="text-xl">{title}</h2>
      {error && (
        <div className="space-y-3 pt-4">
          <ErrorText text={error} />
          <Button variant="outline" className="h-control rounded-full px-5" onClick={() => setTries(tries + 1)}>
            {t("prices.retry")}
          </Button>
        </div>
      )}
      {!error && !changes && (
        <div role="status" aria-label={t("prices.history.loading")} className="space-y-3 pt-4">
          {Array.from({ length: size }, (_, row) => <Skeleton key={row} className="h-16 rounded-lg" />)}
        </div>
      )}
      {!error && changes?.total === 0 && (
        <Empty className="py-10">
          <EmptyHeader>
            <EmptyMedia variant="icon"><History /></EmptyMedia>
            <EmptyTitle>{t("prices.history.empty")}</EmptyTitle>
            <EmptyDescription>{emptyText}</EmptyDescription>
          </EmptyHeader>
        </Empty>
      )}
      {!error && changes && changes.total > 0 && (
        <>
          <ol
            aria-busy={isOld}
            className={cn(
              "divide-y divide-border pt-2 text-sm transition-opacity duration-(--duration-fast) ease-(--ease-standard)",
              isOld && "opacity-50",
            )}
          >
            {changes.items.map(show).map(({ id, name, changed_by, at, values }) => (
              <li key={id} className="space-y-1 py-3">
                <p className="flex flex-wrap items-baseline justify-between gap-x-4">
                  <span className="min-w-0 font-medium break-words">{name}</span>
                  <span className="text-xs text-muted-foreground">{format(parseISO(at), "d MMM yyyy, HH:mm")}</span>
                </p>
                <div className="flex flex-wrap gap-x-4">
                  {values.map(({ label, old, next }) => (
                    <p key={`${label} ${old} ${next}`} className="flex items-center gap-x-1.5 tabular-nums">
                      {label && <span>{label}</span>}
                      <span className="text-muted-foreground">{old}</span>
                      <ArrowRight aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
                      <span className="sr-only">{t("prices.history.to")}</span>
                      <span>{next}</span>
                    </p>
                  ))}
                </div>
                <p className="text-xs break-words text-muted-foreground">
                  {t("prices.history.by", { name: changed_by })}
                </p>
              </li>
            ))}
          </ol>
          {changes.total > size && <Pager list={list} total={changes.total} />}
        </>
      )}
    </section>
  );
}

/** The pager of the other lists (list-pager.tsx) is too wide for this column, and nobody needs another page size here. */
function Pager({ list: { page, size, hrefOf, toPage }, total }: { list: ReturnType<typeof useListParams>; total: number }) {
  const last = Math.ceil(total / size);
  const step = (target: number) => {
    const off = target < 1 || target > last;
    return {
      href: hrefOf(target),
      "aria-disabled": off,
      tabIndex: off ? -1 : undefined,
      className: cn("h-control rounded-full px-4!", off && "pointer-events-none opacity-50"),
      onClick: (event: MouseEvent) => {
        // A click with a key held opens a new tab, as with any link.
        if (event.metaKey || event.ctrlKey || event.shiftKey) return;
        event.preventDefault();
        if (!off) toPage(target);
      },
    };
  };
  return (
    <Pagination aria-label={en.pager.label} className="border-t border-border pt-4">
      <PaginationContent className="w-full justify-between gap-2">
        <PaginationItem>
          <PaginationPrevious text={en.pager.previous} {...step(page - 1)} />
        </PaginationItem>
        <PaginationItem aria-live="polite" className="text-sm text-muted-foreground tabular-nums">
          {en.pager.shown((page - 1) * size + 1, Math.min(total, page * size), total)}
        </PaginationItem>
        <PaginationItem>
          <PaginationNext text={en.pager.next} {...step(page + 1)} />
        </PaginationItem>
      </PaginationContent>
    </Pagination>
  );
}
