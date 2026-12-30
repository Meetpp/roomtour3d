"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { getBusinessStaff } from "@/api";
import { en } from "@/i18n/en";
import { BusinessDetails } from "./business-details";
import { LoadError, Page, Rows, useLoad } from "./parts";
import { StaffList } from "./staff-list";

const t = en.access;

/** One business and its staff, for the Room Tour 3D admin. Nothing here can be changed. */
export function BusinessScreen() {
  const { id } = useParams<{ id: string }>();
  const { data, error, reload } = useLoad(() => getBusinessStaff(id));

  return (
    <Page title={data?.name ?? t.business} text={data ? t.staffCount(data.members.length) : undefined}>
      <Link
        href="/admin/businesses"
        className="inline-flex min-h-10 items-center gap-2 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="size-4" />
        {t.backToBusinesses}
      </Link>
      {error && <LoadError text={error} retry={reload} />}
      {!data && !error && <Rows className="h-16" />}
      {data && (
        <>
          <BusinessDetails business={data} />
          <StaffList members={data.members} />
        </>
      )}
    </Page>
  );
}
