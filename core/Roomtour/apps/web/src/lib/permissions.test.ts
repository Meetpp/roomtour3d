import assert from "node:assert/strict";
import { test } from "node:test";
import type { Role } from "@/api";
import { CAN, can, rolesToInvite, type RoleAction } from "./permissions.ts";

// The table in kb/15-roles-and-permissions.md, section 2. Columns:
// owner, admin, architect, executive, agent, individual.
const COLUMNS: Role[] = ["owner", "admin", "architect", "executive", "agent", "individual"];
const TABLE: Record<RoleAction, string> = {
  open_project: "YYYYYY",
  share_link: "YYYYYY",
  edit_plan: "YYYYNY",
  delete_project: "YYNNNY",
  try_interior: "YYYYNY",
  set_access_and_price: "YYNYNY",
  work_on_leads: "YYNYYN",
  create_booking: "YYNYNN",
  see_activity_of_others: "YYNYNN",
  choose_executives: "YYYNNN",
  choose_agents: "YYNYNN",
  invite_agent: "YYNYNN",
  invite_executive_or_architect: "YYNNNN",
  invite_admin: "YNNNNN",
  manage_staff: "YYNNNN",
};

test("each action matches the table of the kb", () => {
  assert.deepEqual(Object.keys(CAN).sort(), Object.keys(TABLE).sort());
  for (const [action, row] of Object.entries(TABLE) as [RoleAction, string][]) {
    COLUMNS.forEach((role, index) => {
      assert.equal(can(role, action), row[index] === "Y", `${role} ${action}`);
    });
  }
});

test("the Room Tour 3D admin, a buyer and a visitor can do nothing in a project", () => {
  for (const action of Object.keys(CAN) as RoleAction[]) {
    assert.equal(can("platform_admin", action), false, action);
    assert.equal(can("buyer", action), false, action);
    assert.equal(can(undefined, action), false, action);
  }
});

test("only the owner invites an admin, and nobody invites an owner", () => {
  assert.deepEqual(rolesToInvite("owner"), ["executive", "admin", "architect", "agent"]);
  assert.deepEqual(rolesToInvite("admin"), ["executive", "architect", "agent"]);
  assert.deepEqual(rolesToInvite("executive"), ["agent"]);
  for (const role of ["architect", "agent", "individual", "buyer", "platform_admin"] as Role[]) {
    assert.deepEqual(rolesToInvite(role), [], role);
  }
});
