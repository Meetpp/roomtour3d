import type { Action, Role } from "@/api";

/**
 * What each role may do. A copy of CAN in apps/api/app/permissions.py, and of
 * kb/15-roles-and-permissions.md in the root repo. The web uses it only to hide
 * what a person cannot do. The API checks each request again.
 *
 * Change both files together. permissions.test.ts checks the table of the kb.
 */
export type RoleAction =
  | Action
  | "invite_agent"
  | "invite_executive_or_architect"
  | "invite_admin";

const TEAM: Role[] = ["owner", "admin", "executive"];
const MAKERS: Role[] = ["owner", "admin", "architect", "executive", "individual"];
const EVERY_WORKER: Role[] = [...MAKERS, "agent"];

// A role that is not in a row cannot do it. The Room Tour 3D admin and a buyer are in no row.
export const CAN: Record<RoleAction, Role[]> = {
  open_project: EVERY_WORKER,
  share_link: EVERY_WORKER,
  edit_plan: MAKERS,
  delete_project: ["owner", "admin", "individual"],
  try_interior: MAKERS,
  set_access_and_price: ["owner", "admin", "executive", "individual"],
  work_on_leads: ["owner", "admin", "executive", "agent"],
  create_booking: TEAM,
  see_activity_of_others: TEAM,
  choose_executives: ["owner", "admin", "architect"],
  choose_agents: TEAM,
  invite_agent: TEAM,
  invite_executive_or_architect: ["owner", "admin"],
  invite_admin: ["owner"],
  manage_staff: ["owner", "admin"],
};

export const can = (role: Role | undefined | null, action: RoleAction): boolean =>
  !!role && CAN[action].includes(role);

/** The action a person needs to invite each role. Nobody can invite an owner. */
const INVITE_ACTION: Partial<Record<Role, RoleAction>> = {
  admin: "invite_admin",
  architect: "invite_executive_or_architect",
  executive: "invite_executive_or_architect",
  agent: "invite_agent",
};

/** The roles that this role may invite, in the order of the invite form. */
export const rolesToInvite = (role: Role): Role[] =>
  (["executive", "admin", "architect", "agent"] as Role[]).filter((next) => {
    const action = INVITE_ACTION[next];
    return !!action && can(role, action);
  });
