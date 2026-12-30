import type { Role } from "@/api";
import { en } from "../../i18n/en.ts";

// Only these roles have an owner above them. An individual and the Room Tour 3D admin have no business.
const HAS_OWNER: Role[] = ["admin", "architect", "executive", "agent"];

export const blockedText = (role: Role) =>
  [en.access.blockedText(en.auth.roles[role]), HAS_OWNER.includes(role) && en.access.blockedAsk].filter(Boolean).join(" ");
