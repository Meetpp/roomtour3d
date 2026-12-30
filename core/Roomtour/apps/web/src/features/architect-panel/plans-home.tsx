"use client";

import { MENU } from "@/components/shell/role-menu";
import { Waiting } from "@/features/auth/parts";
import { useMe } from "@/features/auth/session";
import { CreateHome } from "./create-home";
import { QueueScreen } from "./queue-screen";

/** "/" is the start page of a role with "Plans" in its menu. The other roles that open it want the list of plans. */
export function PlansHome() {
  const { me, error, reload } = useMe();
  if (!me) return <Waiting error={error} retry={reload} />;
  return MENU[me.role].includes("plansToCheck") ? <CreateHome name={me.name} /> : <QueueScreen />;
}
