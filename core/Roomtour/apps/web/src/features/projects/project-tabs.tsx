import Link from "next/link";
import { LayoutPanelLeft, UsersRound } from "lucide-react";
import type { Action, Project } from "@/api";
import { Button } from "@/components/ui/button";
import { en } from "@/i18n/en";

const PEOPLE_ACTIONS: Action[] = ["choose_executives", "choose_agents", "set_access_and_price"];

/** True when this person can change something on "People and access". */
export const hasPeoplePage = (project: Project) =>
  PEOPLE_ACTIONS.some((action) => project.actions.includes(action));

/** The links between the pages of one project. */
export function ProjectTabs({ project, current }: { project: Project; current: "plans" | "people" }) {
  const people = hasPeoplePage(project);
  // One link to the page that is open helps nobody.
  if (!people && current === "plans") return null;
  const tabs = [
    { id: "plans", href: `/projects/${project.id}`, label: en.projects.plansTab, Icon: LayoutPanelLeft },
    ...(people
      ? [{ id: "people", href: `/projects/${project.id}/people`, label: en.access.peopleAndAccess, Icon: UsersRound }]
      : []),
  ];
  return (
    <nav aria-label={en.projects.tabsLabel} className="flex flex-wrap gap-2">
      {tabs.map(({ id, href, label, Icon }) => (
        <Button
          key={id}
          variant={id === current ? "secondary" : "ghost"}
          className="h-10 rounded-full px-4"
          nativeButton={false}
          render={<Link href={href} aria-current={id === current ? "page" : undefined} />}
        >
          <Icon aria-hidden />
          {label}
        </Button>
      ))}
    </nav>
  );
}
