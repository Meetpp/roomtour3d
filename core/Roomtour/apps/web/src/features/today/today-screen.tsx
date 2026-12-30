"use client";

import Link from "next/link";
import { useCallback, type ReactNode } from "react";
import { Building2, CalendarClock, Eye, FileCheck2, LayoutPanelLeft, Phone, Sun, UserRound } from "lucide-react";
import {
  getActivity,
  getBookingPage,
  getLeadPage,
  getPlanPage,
  getProjectPage,
  type Activity,
  type BookingRow,
  type Lead,
  type PlanSummary,
  type Project,
} from "@/api";
import { t } from "@/messages";
import { IconDot, IconHeading, InitialsDot } from "@/components/icon-heading";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { ChartConfig } from "@/components/ui/chart";
import { Skeleton } from "@/components/ui/skeleton";
import { AddPlanButton } from "@/features/architect-panel/add-plan";
import { useMe } from "@/features/auth/session";
import { findHome } from "@/features/F4-F8/home";
import {
  Donut,
  LoadError,
  Nothing,
  number,
  OverviewBody,
  Panel,
  PeriodSwitch,
  share,
  StatCards,
  useOverview,
  type StatCard,
} from "@/features/overview/parts";
import { STATUSES } from "@/features/F20/leads";
import { callsDue, isDue, openLeads } from "./today";

const RECENT = 5;
const MOST_NEEDS = 8;
const PILL = "h-control rounded-full px-5";

/** Six kinds of lead. Each part has its word and number below the chart (DESIGN.md 2). */
const LEAD_STATUS: ChartConfig = {
  new: { label: t("leads.status.new"), color: "var(--chart-1)" },
  discussion: { label: t("leads.status.discussion"), color: "var(--chart-2)" },
  call_again: { label: t("leads.status.call_again"), color: "var(--chart-3)" },
  hold: { label: t("leads.status.hold"), color: "var(--chart-4)" },
  issue: { label: t("leads.status.issue"), color: "var(--destructive)" },
  booked: { label: t("leads.status.booked"), color: "var(--success)" },
};

const dayAndTime = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
const today = new Intl.DateTimeFormat(undefined, { weekday: "long", day: "numeric", month: "long" });
const homeOf = (lead: Lead) => lead.home_name ?? findHome(lead.home_id)?.name ?? lead.home_id;

type Data = {
  recent: Lead[];
  counts: Record<string, number>;
  calls: Lead[];
  fresh: Lead[];
  activity: Activity;
  projects: Project[];
  bookings: BookingRow[];
  plans: PlanSummary[];
};

/** The first page of an executive and of an agent: what needs them today, and their numbers. */
export function TodayScreen() {
  const { me } = useMe();
  // An agent has no booking records and no plans, and the server refuses both.
  const isAgent = me?.role === "agent";

  const load = useCallback(
    async (days: number): Promise<Data> => {
      const now = new Date();
      const since = new Date(now.getFullYear(), now.getMonth(), now.getDate() - days + 1);
      const [recent, calls, fresh, activity, projects, bookings, plans] = await Promise.all([
        getLeadPage({ page: 1, size: RECENT }),
        getLeadPage({ page: 1, size: 100, status: "call_again" }),
        getLeadPage({ page: 1, size: MOST_NEEDS, status: "new" }),
        getActivity({ since, homeId: "", memberId: "" }),
        getProjectPage({ page: 1, size: 3 }),
        isAgent ? null : getBookingPage({ page: 1, size: MOST_NEEDS, status: "builder" }),
        isAgent ? null : getPlanPage({ page: 1, size: MOST_NEEDS, status: ["check", "failed"] }),
      ]);
      return {
        recent: recent.items,
        counts: recent.counts,
        calls: calls.items,
        fresh: fresh.items,
        activity,
        projects: projects.items,
        bookings: bookings?.items ?? [],
        plans: plans?.items.filter((plan) => plan.canEdit) ?? [],
      };
    },
    [isAgent],
  );
  const { data, period, setPeriod, problem, retry, updating } = useOverview(load);

  return (
    <div className="mx-auto w-full max-w-content space-y-4 px-6 pt-2 pb-10">
      <IconHeading
        icon={Sun}
        title={t("today.title")}
        text={me ? t("today.hello", { name: me.name.split(" ")[0], date: today.format(new Date()) }) : " "}
        filters={<PeriodSwitch period={period} onPeriod={setPeriod} updating={updating} />}
        action={
          me && (
            isAgent ? (
              <Button render={<Link href="/projects" />} nativeButton={false} className={`${PILL} max-sm:w-full`}>
                {t("today.share")}
              </Button>
            ) : (
              <AddPlanButton className={`${PILL} max-sm:w-full`}>{t("overview.add")}</AddPlanButton>
            )
          )
        }
      />

      {problem ? (
        <LoadError problem={problem} onRetry={retry} />
      ) : !data ? (
        <OverviewBody />
      ) : (
        <div aria-busy={updating} className="space-y-4">
          <StatCards items={totals(data, period, isAgent)} />
          <div className="grid gap-4 lg:grid-cols-3">
            <Needs data={data} />
            <Panel title={t("today.status.title")} text={t("today.status.text")}>
              {data.recent.length === 0 ? (
                <Nothing title={t("today.leads.empty.title")} text={t("today.leads.empty.text")} />
              ) : (
                <Donut
                  rows={STATUSES.filter((key) => data.counts[key]).map((key) => ({ key, count: data.counts[key] }))}
                  config={LEAD_STATUS}
                  total={allLeads(data.counts)}
                  label={t("today.status.total")}
                />
              )}
            </Panel>
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            <LastLeads leads={data.recent} />
            {!isAgent && <Team results={data.activity.results} days={period} />}
            <Projects projects={data.projects} isAgent={isAgent} />
          </div>
        </div>
      )}
    </div>
  );
}

const allLeads = (counts: Data["counts"]) => openLeads(counts) + (counts.booked ?? 0);

function totals({ activity, counts }: Data, days: number, isAgent: boolean): StatCard[] {
  return [
    {
      id: "visits",
      label: t("today.visits"),
      icon: Eye,
      value: number.format(activity.link_opens),
      help: t("today.visits.help", { visitors: number.format(activity.visitors), days }),
    },
    {
      id: "interested",
      label: t("today.interested"),
      icon: Phone,
      value: number.format(activity.interested),
      help: t("today.interested.help", { days }),
    },
    {
      id: "open",
      label: t(isAgent ? "today.open.mine" : "today.open"),
      icon: UserRound,
      value: number.format(openLeads(counts)),
      help: t("today.open.help", { new: number.format(counts.new ?? 0) }),
    },
    {
      id: "booked",
      label: t("today.booked"),
      icon: CalendarClock,
      value: number.format(counts.booked ?? 0),
      help: allLeads(counts)
        ? t("today.booked.help", { share: share(counts.booked ?? 0, allLeads(counts)) })
        : t("today.leads.empty.title"),
    },
  ];
}

type Need = { id: string; icon: typeof Phone; title: string; text: string; href: string; open: string; due?: boolean };

/** Calls first, then what waits for the builder, then new leads. */
function needsOf({ calls, bookings, plans, fresh }: Data): Need[] {
  return [
    ...callsDue(calls).map((lead) => ({
      id: `call-${lead.id}`,
      icon: Phone,
      title: t("today.need.call", { name: lead.name }),
      text: t("today.need.call.text", { home: homeOf(lead), date: dayAndTime.format(new Date(lead.call_at!)) }),
      href: `/leads?lead=${lead.id}`,
      open: t("today.need.lead.open"),
      due: isDue(lead.call_at!),
    })),
    ...bookings.map((booking) => ({
      id: `booking-${booking.id}`,
      icon: CalendarClock,
      title: t("today.need.booking", { name: booking.buyer }),
      text: t("today.need.booking.text", { project: booking.project, unit: booking.unit }),
      href: `/bookings/${booking.id}`,
      open: t("today.need.booking.open"),
    })),
    ...plans.map((plan) => ({
      id: `plan-${plan.id}`,
      icon: FileCheck2,
      title: t("today.need.plan", { name: plan.name }),
      text: t(plan.status === "failed" ? "today.need.plan.failed" : "today.need.plan.text"),
      href: `/check?plan=${plan.id}`,
      open: t("today.need.plan.open"),
    })),
    ...fresh.map((lead) => ({
      id: `new-${lead.id}`,
      icon: UserRound,
      title: t("today.need.new", { name: lead.name }),
      text: homeOf(lead),
      href: `/leads?lead=${lead.id}`,
      open: t("today.need.lead.open"),
    })),
  ];
}

function Needs({ data }: { data: Data }) {
  const needs = needsOf(data);
  return (
    <Panel title={t("today.needs.title")} text={t("today.needs.text")} className="lg:col-span-2">
      {needs.length === 0 ? (
        <Nothing title={t("today.needs.empty.title")} text={t("today.needs.empty.text")} />
      ) : (
        <ul className="divide-y divide-border">
          {needs.slice(0, MOST_NEEDS).map(({ id, icon, title, text, href, open, due }) => (
            <Row key={id} icon={<IconDot icon={icon} />} title={title} text={text}>
              {due && <Badge variant="secondary"><span aria-hidden className="size-2 rounded-full bg-warning" />{t("today.due")}</Badge>}
              <Button render={<Link href={href} />} nativeButton={false} variant="secondary" className={PILL}>
                {open}
              </Button>
            </Row>
          ))}
        </ul>
      )}
    </Panel>
  );
}

function Row({ icon, title, text, children }: { icon: ReactNode; title: string; text: string; children?: ReactNode }) {
  return (
    <li className="flex flex-wrap items-center gap-3 py-3">
      {icon}
      <div className="min-w-0 flex-1 basis-40">
        <p className="truncate font-medium">{title}</p>
        <p className="text-sm break-words text-muted-foreground">{text}</p>
      </div>
      {children}
    </li>
  );
}

function More({ href, label }: { href: string; label: string }) {
  return (
    <Button render={<Link href={href} />} nativeButton={false} variant="ghost" className={`${PILL} mt-auto self-start`}>
      {label}
    </Button>
  );
}

function LastLeads({ leads }: { leads: Lead[] }) {
  return (
    <Panel title={t("today.leads.title")} text={t("today.leads.text")}>
      {leads.length === 0 ? (
        <Nothing title={t("today.leads.empty.title")} text={t("today.leads.empty.text")} />
      ) : (
        <ul className="divide-y divide-border">
          {leads.map((lead) => (
            <li key={lead.id}>
              <Link href={`/leads?lead=${lead.id}`} className="flex items-center gap-3 rounded-lg py-3 hover:bg-surface-hover focus-visible:ring-2 focus-visible:ring-ring">
                <InitialsDot name={lead.name} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{lead.name}</span>
                  <span className="block truncate text-sm text-muted-foreground">{homeOf(lead)}</span>
                </span>
                <Badge variant="secondary">{t(`leads.status.${lead.status}`)}</Badge>
              </Link>
            </li>
          ))}
        </ul>
      )}
      <More href="/leads" label={t("today.leads.all")} />
    </Panel>
  );
}

/** The executive and the agents that they invited. */
function Team({ results, days }: { results: Activity["results"]; days: number }) {
  return (
    <Panel title={t("today.team.title")} text={t("today.team.text", { days })}>
      {results.length === 0 ? (
        <Nothing title={t("today.team.empty.title")} text={t("today.team.empty.text")} />
      ) : (
        <ul className="divide-y divide-border">
          {results.slice(0, RECENT).map((person) => (
            <Row
              key={person.id}
              icon={<InitialsDot name={person.name} />}
              title={person.name}
              text={t("today.team.row", {
                opens: number.format(person.opens),
                interested: number.format(person.interested),
                booked: number.format(person.booked),
              })}
            />
          ))}
        </ul>
      )}
      <More href="/team" label={t("today.team.all")} />
    </Panel>
  );
}

function Projects({ projects, isAgent }: { projects: Project[]; isAgent: boolean }) {
  return (
    <Panel title={t(isAgent ? "today.projects.share" : "today.projects.title")} text={t("today.projects.text")}>
      {projects.length === 0 ? (
        <Nothing title={t("today.projects.empty.title")} text={t(isAgent ? "today.projects.empty.agent" : "today.projects.empty.text")} />
      ) : (
        <ul className="divide-y divide-border">
          {projects.map((project) => (
            <Row key={project.id} icon={<IconDot icon={isAgent ? Building2 : LayoutPanelLeft} />} title={project.name} text={project.address || project.organization_name || ""}>
              {project.is_sample && <Badge variant="outline">{t("today.sample")}</Badge>}
              <Button render={<Link href={`/projects/${project.id}`} />} nativeButton={false} variant="secondary" className={PILL}>
                {t("today.projects.open")}
              </Button>
            </Row>
          ))}
        </ul>
      )}
      <More href="/projects" label={t("today.projects.all")} />
    </Panel>
  );
}

/** The whole page while the route loads. */
export function TodaySkeleton() {
  return (
    <div className="mx-auto w-full max-w-content space-y-4 px-6 pt-2 pb-10">
      <div className="flex items-center gap-4 border-b border-border pb-5">
        <Skeleton className="size-14 shrink-0 rounded-2xl" />
        <div className="min-w-0 flex-1 space-y-2">
          <Skeleton className="h-9 w-40" />
          <Skeleton className="h-4 w-64 max-w-full" />
        </div>
      </div>
      <OverviewBody />
    </div>
  );
}
