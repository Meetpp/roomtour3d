"use client";

import Link from "next/link";
import { CalendarCheck, ChevronRight, FileCheck, FilePen, ListFilter, LockKeyhole, SearchX } from "lucide-react";
import { getBookingPage, type BookingRow, type BookingStatus } from "@/api";
import { ListPager } from "@/components/list-pager";
import { HeaderSearch, HeaderSelect } from "@/components/header-filters";
import { IconDot } from "@/components/icon-heading";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { formatPrice } from "@/features/architect-panel/settings";
import { errorText, useMe } from "@/features/auth/session";
import { LoadError, Page, PILL, Rows, SampleBadge } from "@/features/F19/parts";
import { useListParams, useSearchBox } from "@/hooks/use-list-params";
import { usePaged } from "@/hooks/use-paged";
import { en } from "@/i18n/en";
import { t } from "@/messages";
import { momentText, STATUS_CLASS } from "./record";

const STATUSES: BookingStatus[] = ["builder", "buyer", "confirmed"];

export const StatusBadge = ({ status }: Pick<BookingRow, "status">) => (
  <Badge className={STATUS_CLASS[status]}>{t(`bookings.status.${status}`)}</Badge>
);

/** All booking records that this person may see. The API decides which ones. */
export function BookingsScreen() {
  const { me } = useMe();
  const list = useListParams();
  const [search, setSearch] = useSearchBox(list);
  const { data, error, reload } = usePaged(getBookingPage, list.query, list.toPage, !!me);
  const filtered = !!(list.q || list.status);
  // Nothing to search before the first record.
  const hasList = !!data && !error && (data.total > 0 || filtered);

  return (
    <Page
      icon={CalendarCheck}
      title={t("bookings.title")}
      count={hasList ? data.total : undefined}
      text={t("bookings.text")}
      filters={
        hasList && (
          <div role="search" className="flex w-full gap-2 max-sm:flex-col">
            <HeaderSearch
              id="bookings-search"
              label={t("bookings.search")}
              placeholder={t("bookings.search.example")}
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
            <HeaderSelect
              id="bookings-filter"
              label={t("leads.status")}
              icon={ListFilter}
              className="shrink-0 sm:w-44"
              value={list.status}
              onValue={(status) => list.set({ status })}
              options={[
                { value: "", label: t("leads.filter.all") },
                ...STATUSES.map((id) => ({
                  value: id,
                  label: t("leads.filter.status", { status: t(`bookings.status.${id}`), count: data.counts[id] ?? 0 }),
                })),
              ]}
            />
          </div>
        )
      }
    >
      {error ? (
        <LoadError text={errorText(error)} retry={reload} />
      ) : !data ? (
        <Rows count={4} className="h-20" />
      ) : !data.total && !filtered ? (
        <Empty className="panel py-16">
          <EmptyHeader>
            <EmptyMedia variant="icon"><FileCheck /></EmptyMedia>
            <EmptyTitle>{t("bookings.empty.title")}</EmptyTitle>
            <EmptyDescription>{t("bookings.empty.text")}</EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button className={PILL} nativeButton={false} render={<Link href="/leads" />}>{t("bookings.empty.action")}</Button>
          </EmptyContent>
        </Empty>
      ) : (
        <>
          {!data.total && (
            <Empty className="panel py-16">
              <EmptyHeader>
                <EmptyMedia variant="icon"><SearchX /></EmptyMedia>
                <EmptyTitle>{t("bookings.none")}</EmptyTitle>
              </EmptyHeader>
              <EmptyContent>
                <Button
                  variant="secondary"
                  className={PILL}
                  onClick={() => {
                    setSearch("");
                    list.set({ q: "", status: "" });
                  }}
                >
                  {t("bookings.showAll")}
                </Button>
              </EmptyContent>
            </Empty>
          )}
          <ul aria-label={t("bookings.list")} className="space-y-3">
            {data.items.map((row) => (
              <li key={row.id}>
                <Link
                  href={`/bookings/${row.id}`}
                  className="interactive flex items-center gap-4 rounded-2xl border border-border bg-surface-1 p-4 shadow-raised focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                >
                  <IconDot icon={row.status === "confirmed" ? LockKeyhole : FilePen} />
                  <span className="grid min-w-0 flex-1 gap-x-4 gap-y-1 sm:grid-cols-3 sm:items-center">
                    <span className="min-w-0">
                      <span className="block truncate font-medium">{row.buyer}</span>
                      <span className="block text-sm text-muted-foreground">
                        {momentText(row.buyer_confirmed_at ?? row.created_at, row.time_zone)}
                      </span>
                    </span>
                    <span className="min-w-0 text-sm">
                      <span className="block truncate">{t("bookings.unit", { unit: row.unit })}, {en.units.floor(row.floor)}</span>
                      <span className="flex items-center gap-2 text-muted-foreground">
                        <span className="truncate">{row.project}</span>
                        {row.is_sample && <SampleBadge />}
                      </span>
                    </span>
                    <span className="flex flex-wrap items-center gap-2 sm:justify-between">
                      <span className="text-sm font-medium tabular-nums">{formatPrice(row.price, row.currency)}</span>
                      <StatusBadge status={row.status} />
                    </span>
                  </span>
                  <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                </Link>
              </li>
            ))}
          </ul>
          <ListPager list={list} total={data.total} />
        </>
      )}
    </Page>
  );
}
