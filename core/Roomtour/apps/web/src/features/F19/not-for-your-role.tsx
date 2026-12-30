import Link from "next/link";
import { usePathname } from "next/navigation";
import { ShieldX } from "lucide-react";
import type { Role } from "@/api";
import { address, MENU } from "@/components/shell/role-menu";
import { Button } from "@/components/ui/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { en } from "@/i18n/en";
import { blockedText } from "./blocked-text";
import { PILL } from "./parts";

const t = en.access;

export function NotForYourRole({ role }: { role: Role }) {
  // The Room Tour 3D admin has no plan. Their own page about payments is the one for the prices.
  const isPayment = usePathname() === address("payment");
  const next = role === "platform_admin" && isPayment ? "payments" : MENU[role][0];
  return (
    <Empty>
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <ShieldX />
        </EmptyMedia>
        <EmptyTitle>
          <h1>{t.blockedTitle}</h1>
        </EmptyTitle>
        <EmptyDescription>{blockedText(role)}</EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <Button className={PILL} nativeButton={false} render={<Link href={address(next)} />}>
          {t.goTo(t.menu[next])}
        </Button>
      </EmptyContent>
    </Empty>
  );
}
