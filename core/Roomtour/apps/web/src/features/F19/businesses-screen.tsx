"use client";

import Link from "next/link";
import { useState } from "react";
import { Building2, ChevronRight } from "lucide-react";
import { getBusinesses } from "@/api";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Input } from "@/components/ui/input";
import { en } from "@/i18n/en";
import { StatusBadge } from "./business-details";
import { LoadError, Page, Rows, useLoad } from "./parts";

const t = en.access;

/** Every business, for the Room Tour 3D admin. The shell and the API refuse the other roles. */
export function BusinessesScreen() {
  const { data, error, reload } = useLoad(async () =>
    (await Promise.all((["approved", "pending", "rejected"] as const).map(getBusinesses))).flat()
  );
  const [query, setQuery] = useState("");
  const words = query.trim().toLowerCase();
  const rows = data?.filter((business) =>
    [business.name, business.city, business.owner_name, business.owner_email].join(" ").toLowerCase().includes(words)
  );

  return (
    <Page
      icon={Building2}
      title={t.menu.businesses}
      text={t.businessesText}
      action={
        <Input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={en.auth.search}
          aria-label={en.auth.search}
          className="h-10 rounded-full px-4 sm:max-w-xs"
        />
      }
    >
      {error && <LoadError text={error} retry={reload} />}
      {!rows && !error && <Rows className="h-16" />}
      {rows?.length === 0 && (
        <Empty className="rounded-2xl bg-surface-1 py-12">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <Building2 />
            </EmptyMedia>
            <EmptyTitle>{words ? en.auth.noMatchTitle : t.businessesEmpty}</EmptyTitle>
            <EmptyDescription>{words ? en.auth.noMatchText : t.businessesEmptyText}</EmptyDescription>
          </EmptyHeader>
        </Empty>
      )}
      {!!rows?.length && (
        <ul className="panel divide-y divide-border overflow-hidden">
          {rows.map((business) => (
            <li key={business.id}>
              <Link
                href={`/admin/businesses/${business.id}`}
                className="flex items-center gap-3 px-4 py-4 text-sm transition-colors outline-none hover:bg-surface-hover focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset sm:px-6"
              >
                <span className="grid min-w-0 flex-1 gap-2 sm:grid-cols-[2fr_2fr_1fr] sm:items-center sm:gap-4">
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{business.name}</span>
                    <span className="block truncate text-muted-foreground">{business.city}</span>
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate">{business.owner_name}</span>
                    <span className="block truncate text-muted-foreground">{business.owner_email}</span>
                  </span>
                  <span>
                    <StatusBadge status={business.status} />
                  </span>
                </span>
                <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Page>
  );
}
