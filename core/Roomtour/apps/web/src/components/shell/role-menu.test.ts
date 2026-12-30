import assert from "node:assert/strict";
import { test } from "node:test";
import type { Role } from "@/api";
import { activeModule, address, isBlocked, isOpenWhileWaiting, MENU, isInAccountMenu, splitForAppBar } from "./role-menu.ts";

const ROLES: Role[] = [
  "platform_admin", "owner", "admin", "architect", "executive", "agent", "buyer", "individual",
];

test("each role gets its modules, in the order of the requirement", () => {
  assert.deepEqual(MENU.owner, [
    "overview", "projects", "leads", "bookings", "team", "activity", "payment", "settings",
  ]);
  assert.deepEqual(MENU.admin, MENU.owner);
  assert.deepEqual(MENU.architect, ["plansToCheck", "projects", "settings"]);
  assert.deepEqual(MENU.executive, [
    "today", "plansToCheck", "leads", "projects", "bookings", "myAgents", "activity", "settings",
  ]);
  assert.deepEqual(MENU.agent, ["today", "projectsToShare", "myLeads", "myResults", "settings"]);
  assert.deepEqual(MENU.buyer, ["savedHomes", "compare", "myBookings", "settings"]);
  assert.deepEqual(MENU.individual, ["plansToCheck", "myHomes", "compare", "images", "settings"]);
  assert.deepEqual(MENU.platform_admin, ["adminOverview", "requests", "businesses", "payments", "planReading", "privacyPolicy", "security", "settings"]);
});

test("no role is blocked from a module of its own menu, or from a page below it", () => {
  for (const role of ROLES) {
    for (const id of MENU[role]) {
      assert.equal(isBlocked(role, address(id)), false, `${role} ${id}`);
      assert.equal(isBlocked(role, `${address(id)}/more`), false, `${role} ${id}`);
    }
  }
});

test("a module of a different role is blocked", () => {
  assert.equal(isBlocked("agent", address("team")), true);
  assert.equal(isBlocked("agent", `${address("team")}/invite`), true);
  assert.equal(isBlocked("architect", address("leads")), true);
  assert.equal(isBlocked("executive", address("payment")), true);
  assert.equal(isBlocked("owner", address("requests")), true);
  assert.equal(isBlocked("owner", address("planReading")), true);
  assert.equal(isBlocked("owner", address("privacyPolicy")), true);
  assert.equal(isBlocked("platform_admin", address("projects")), true);
  assert.equal(isBlocked("buyer", address("projects")), true);
});

test("a page that is not a module stays open for each role", () => {
  for (const role of ROLES) {
    for (const page of ["/login", "/s/KIM-4F7Q.abc", "/view", "/teamwork"]) {
      assert.equal(isBlocked(role, page), false, `${role} ${page}`);
    }
  }
});

test("a role that can add a plan opens the plan list at / and each page that the steps lead to", () => {
  for (const page of ["/"]) {
    for (const role of ["owner", "admin", "architect", "executive", "individual"] as Role[]) {
      assert.equal(isBlocked(role, page), false, `${role} ${page}`);
    }
    for (const role of ["agent", "buyer", "platform_admin"] as Role[]) {
      assert.equal(isBlocked(role, page), true, `${role} ${page}`);
    }
  }
});

test("only a role that can add a plan opens the page that corrects it", () => {
  for (const page of ["/check"]) {
    for (const role of ["owner", "admin", "architect", "executive", "individual"] as Role[]) {
      assert.equal(isBlocked(role, page), false, `${role} ${page}`);
    }
    for (const role of ["agent", "buyer", "platform_admin"] as Role[]) {
      assert.equal(isBlocked(role, page), true, `${role} ${page}`);
    }
  }
});

test("the invitations belong to the team: who has the team in the menu can open them", () => {
  for (const role of ["owner", "admin", "executive"] as Role[]) {
    assert.equal(isBlocked(role, "/invitations"), false, role);
  }
  for (const role of ["architect", "agent", "buyer", "individual", "platform_admin"] as Role[]) {
    assert.equal(isBlocked(role, "/invitations"), true, role);
  }
});

test("a person who works alone opens the payment page from the account menu, not from the side menu", () => {
  assert.equal(isBlocked("individual", "/billing"), false);
  assert.equal(activeModule("individual", "/billing"), "payment");
  assert.equal(MENU.individual.includes("payment"), false);
  assert.equal(isInAccountMenu("individual", "payment"), true);
  assert.equal(isInAccountMenu("owner", "payment"), false);
  for (const role of ["architect", "executive", "agent", "buyer", "platform_admin"] as Role[]) {
    assert.equal(isBlocked(role, "/billing"), true, role);
  }
});

test("no address of a role starts with /architect any more", async () => {
  const { MODULE_ADDRESSES } = await import("./role-menu.ts");
  for (const page of MODULE_ADDRESSES) assert.equal(page.startsWith("/architect"), false, page);
  // "/" has its own page, so the page for modules in work does not get it.
  assert.equal(MODULE_ADDRESSES.includes("/"), false);
});

test("the menu marks the module of the page, and only one", () => {
  const cases: [Role, string, string | undefined][] = [
    ["owner", "/projects/1/people", "projects"],
    ["owner", "/invitations", "team"],
    ["executive", "/invitations", "myAgents"],
    ["architect", "/", "plansToCheck"],
    ["architect", "/projects", "projects"],
    ["architect", "/settings", "settings"],
    ["individual", "/", "plansToCheck"],
    ["executive", "/", "plansToCheck"],
    ["executive", "/today", "today"],
    ["owner", "/", undefined],
    ["agent", "/leads", "myLeads"],
    ["owner", "/teamwork", undefined],
  ];
  for (const [role, page, module] of cases) {
    assert.equal(activeModule(role, page), module, `${role} ${page}`);
  }
});

test("each role opens its first tab after sign-in, and has a settings tab", async () => {
  const { firstPage, settingsPage } = await import("./role-menu.ts");
  const FIRST: Record<Role, string> = {
    owner: "/overview",
    admin: "/overview",
    architect: "/",
    executive: "/today",
    agent: "/today",
    individual: "/",
    platform_admin: "/admin/overview",
    buyer: "/my-homes",
  };
  for (const role of ROLES) {
    assert.equal(firstPage(role), FIRST[role], role);
    assert.equal(isBlocked(role, settingsPage(role)), false, role);
  }
  for (const role of ROLES) assert.equal(settingsPage(role), "/settings", role);
});

test("the app bar has 5 places at most, and no page of a role is lost", () => {
  for (const role of ROLES) {
    const { tabs, more } = splitForAppBar(MENU[role]);
    assert.ok(tabs.length + (more.length ? 1 : 0) <= 5, role);
    assert.notEqual(more.length, 1, `${role}: "More" with one page is a wasted tap`);
    assert.deepEqual([...tabs, ...more], MENU[role], role);
  }
  assert.deepEqual(splitForAppBar(MENU.owner).tabs, ["overview", "projects", "leads", "bookings"]);
  assert.deepEqual(splitForAppBar(MENU.agent).more, []);
});

test("a business that waits for approval opens its own page and the account only", () => {
  for (const page of ["/pending", "/account", "/settings"]) assert.ok(isOpenWhileWaiting(page), page);
  for (const page of ["/", "/overview", "/projects", "/team", "/invitations", "/billing"])
    assert.ok(!isOpenWhileWaiting(page), page);
});
