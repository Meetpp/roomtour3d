"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { SearchX } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { landingPath, useNavUser } from "@/features/auth/session";
import { en } from "@/i18n/en";
import { PILL } from "./parts";

const t = en.access;

/** An address with no page. The frame stays, so the menu is there too. */
export function NotFoundScreen() {
  const me = useNavUser(usePathname());
  return (
    <Empty>
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <SearchX />
        </EmptyMedia>
        <EmptyTitle>
          <h1>{t.noPageTitle}</h1>
        </EmptyTitle>
        <EmptyDescription>{t.noPageText}</EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <Button className={PILL} nativeButton={false} render={<Link href={me ? landingPath(me) : "/"} />}>
          {t.goToFirstPage}
        </Button>
      </EmptyContent>
    </Empty>
  );
}
