"use client";

import { usePathname } from "next/navigation";
import { Hammer } from "lucide-react";
import { activeModule } from "@/components/shell/role-menu";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Waiting } from "@/features/auth/parts";
import { useMe } from "@/features/auth/session";
import { en } from "@/i18n/en";

const t = en.access;

/** A module of the menu that has no page yet. A real page takes its place by itself. */
export function InWorkScreen() {
  const { me, error, reload } = useMe();
  const pathname = usePathname();
  if (!me) return <Waiting error={error} retry={reload} />;
  const id = activeModule(me.role, pathname);
  if (!id) return null; // The shell shows "not for your role".

  return (
    <Empty>
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <Hammer />
        </EmptyMedia>
        <EmptyTitle>
          <h1>{t.inWorkTitle(t.menu[id])}</h1>
        </EmptyTitle>
        <EmptyDescription>{t.inWorkText}</EmptyDescription>
      </EmptyHeader>
    </Empty>
  );
}
