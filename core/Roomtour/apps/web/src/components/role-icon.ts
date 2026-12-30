import { BriefcaseBusiness, Crown, DraftingCompass, House, ShieldCheck, UserRound, type LucideIcon } from "lucide-react";

/** The icon of each role. Always next to the name of the role. */
const ICONS: Record<string, LucideIcon> = {
  owner: Crown,
  admin: ShieldCheck,
  architect: DraftingCompass,
  executive: BriefcaseBusiness,
  agent: UserRound,
  individual: House,
};

export const roleIcon = (role: string): LucideIcon => ICONS[role] ?? UserRound;
