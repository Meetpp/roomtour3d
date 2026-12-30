import type { ReactNode } from "react";
import type { Member, TeamMember } from "@/api";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { InitialsDot } from "@/components/icon-heading";
import { roleIcon } from "@/components/role-icon";
import { Badge } from "@/components/ui/badge";
import { en } from "@/i18n/en";

const t = en.access;

function Tags({ title, empty, items }: { title: string; empty: string; items: string[] }) {
  return (
    <div className="space-y-2">
      <h3 className="text-xs text-muted-foreground">{title}</h3>
      {items.length === 0 && <p className="text-sm">{empty}</p>}
      <ul className="flex flex-wrap gap-2">
        {items.map((item, index) => (
          // Two projects can have the same name.
          <li key={index} className="max-w-full">
            <Badge variant="secondary" className="h-auto max-w-full whitespace-normal">
              {item}
            </Badge>
          </li>
        ))}
      </ul>
    </div>
  );
}

function RoleBadge({ role }: { role: Member["role"] }) {
  const Icon = roleIcon(role);
  return (
    <Badge variant="secondary" className="h-7 gap-2 px-3 text-sm font-normal">
      <Icon aria-hidden />
      {en.auth.roles[role]}
    </Badge>
  );
}

/** The people of a business. Each row opens to show what the person can do. */
export function StaffList<T extends Member | TeamMember>({
  members,
  action,
}: {
  members: T[];
  /** The control at the end of a row, for a reader who can change the staff. */
  action?: (member: T) => ReactNode;
}) {
  return (
    <Accordion className="panel overflow-hidden">
      {members.map((member) => (
        <AccordionItem key={member.id} value={member.id} className="relative">
          <AccordionTrigger className="cursor-pointer items-center gap-3 rounded-none px-4 py-4 font-normal hover:bg-surface-hover hover:no-underline sm:px-6">
            <InitialsDot name={member.name} />
            <span className="grid min-w-0 flex-1 gap-2 pe-12 sm:grid-cols-[2fr_1fr_1fr] sm:items-center sm:gap-4">
              <span className="min-w-0">
                <span className="block truncate font-medium">{member.name}</span>
                <span className="block truncate text-muted-foreground">{member.email}</span>
              </span>
              <span>
                <RoleBadge role={member.role} />
              </span>
              <span className="text-muted-foreground">
                {member.invited_by ? `${t.invitedBy} ${member.invited_by}` : t.noInviter(member.role === "owner")}
              </span>
            </span>
          </AccordionTrigger>
          {/* Beside the trigger, not in it: a button cannot hold a button. */}
          {action && <div className="absolute top-4 end-10 sm:end-12">{action(member)}</div>}
          <AccordionContent className="space-y-4 px-4 pt-2 pb-4 sm:px-6">
            <Tags
              title={t.canDo}
              empty={t.canDoNothing}
              items={member.actions.map((name) => t.actionNames[name])}
            />
            {"projects" in member && (
              <Tags title={t.canOpen} empty={t.canOpenNothing} items={member.projects} />
            )}
          </AccordionContent>
        </AccordionItem>
      ))}
    </Accordion>
  );
}
