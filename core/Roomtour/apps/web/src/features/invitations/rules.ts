import type { Me, Role } from "@/api";
import { rolesToInvite } from "@/lib/permissions";

/** The roles that this person can invite. Empty when they cannot invite. The API checks it again. */
export function invitableRoles(me: Me | null | undefined): Role[] {
  return me?.organization?.status === "approved" ? rolesToInvite(me.role) : [];
}
