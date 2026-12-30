"use client";

import Link from "next/link";
import { Bar, BarChart, Cell, XAxis, YAxis } from "recharts";
import { Building2, Eye, LayoutPanelLeft, UserRound } from "lucide-react";
import { getOverview, type Overview } from "@/api";
import { t, type MessageKey } from "@/messages";
import { Button } from "@/components/ui/button";
import { AddPlanButton } from "@/features/architect-panel/add-plan";
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart";
import {
  Donut,
  LoadError,
  Nothing,
  number,
  OverviewBody,
  PageHeader,
  Panel,
  PeriodSwitch,
  PLAN_STATUS,
  RoleBars,
  share,
  StatCards,
  TrendChart,
  useChartMotion,
  useOverview,
} from "./parts";

export { OverviewSkeleton } from "./parts";

/** Three kinds of the same thing (DESIGN.md 2): each series has a chart colour and its word in the legend. */
const TREND: ChartConfig = {
  visits: { label: t("overview.series.visits"), color: "var(--chart-1)" },
  leads: { label: t("overview.series.leads"), color: "var(--chart-2)" },
  plans: { label: t("overview.series.plans"), color: "var(--chart-3)" },
};

const LEAD_STATUS: ChartConfig = {
  new: { label: t("leads.status.new"), color: "var(--chart-1)" },
  discussion: { label: t("leads.status.discussion"), color: "var(--chart-2)" },
  call_again: { label: t("leads.status.call_again"), color: "var(--chart-3)" },
  hold: { label: t("leads.status.hold"), color: "var(--chart-4)" },
  issue: { label: t("leads.status.issue"), color: "var(--destructive)" },
  booked: { label: t("leads.status.booked"), color: "var(--success)" },
};

const ROLES = ["owner", "admin", "architect", "executive", "agent"];

/** The Overview of one business, for its owner and admins. */
export function OverviewScreen() {
  const { data, period, setPeriod, problem, retry, updating } = useOverview(getOverview);
  // A business that was just approved has nothing to count. Rows of zeros look like a fault.
  const isNew =
    !!data && !data.totals.plans && !data.totals.projects && !data.totals.leads && data.daily.every((day) => !day.visits);

  return (
    <div className="mx-auto w-full max-w-content space-y-4 px-6 pt-2 pb-10">
      <PageHeader
        title={t("overview.title")}
        text={t("overview.text")}
        filters={!isNew && <PeriodSwitch period={period} onPeriod={setPeriod} updating={updating} />}
        action={
          <AddPlanButton className="h-control rounded-full px-5 max-sm:w-full">{t("overview.add")}</AddPlanButton>
        }
      />

      {problem ? (
        <LoadError problem={problem} onRetry={retry} />
      ) : !data ? (
        <OverviewBody />
      ) : isNew ? (
        <StartHere />
      ) : (
        <div aria-busy={updating} className="space-y-4">
          <Totals overview={data} />
          <Panel title={t("overview.trend.title")} text={t("overview.trend.text", { days: data.days })}>
            {data.daily.every((day) => !day.plans && !day.leads && !day.visits) ? (
              <Nothing title={t("overview.trend.empty.title")} text={t("overview.trend.empty.text")} />
            ) : (
              <TrendChart rows={data.daily} config={TREND} />
            )}
          </Panel>
          <div className="grid gap-4 lg:grid-cols-3">
            <Panel title={t("overview.plans.title")} text={t("overview.plans.text")}>
              {data.totals.plans === 0 ? (
                <Nothing title={t("overview.plans.empty.title")} text={t("overview.plans.empty.text")} />
              ) : (
                <Donut rows={data.plans_by_status} config={PLAN_STATUS} total={data.totals.plans} label={t("overview.plans")} />
              )}
            </Panel>
            <LeadStatus rows={data.leads_by_status} />
            <Panel title={t("overview.team.title")} text={t("overview.team.text", { total: number.format(data.totals.members) })}>
              <RoleBars rows={data.members_by_role} roles={ROLES} total={data.totals.members} />
            </Panel>
          </div>
        </div>
      )}
    </div>
  );
}

const STEPS: { id: string; icon: typeof Eye; title: MessageKey; text: MessageKey; open?: MessageKey; href?: string }[] = [
  { id: "plan", icon: LayoutPanelLeft, title: "overview.start.plan", text: "overview.start.plan.text" },
  { id: "team", icon: UserRound, title: "overview.start.team", text: "overview.start.team.text", open: "overview.start.team.open", href: "/team" },
  { id: "share", icon: Building2, title: "overview.start.share", text: "overview.start.share.text", open: "overview.start.share.open", href: "/projects" },
];

/** The first visit of a new business: what to do, in place of empty charts. */
function StartHere() {
  return (
    <Panel title={t("overview.start.title")} text={t("overview.start.text")}>
      <ol className="divide-y divide-border">
        {STEPS.map(({ id, icon: Icon, title, text, open, href }) => (
          <li key={id} className="flex flex-wrap items-center gap-4 py-4">
            <span className="grid size-control shrink-0 place-items-center rounded-full bg-surface-2">
              <Icon aria-hidden className="size-4" />
            </span>
            <div className="min-w-0 flex-1 basis-48">
              <p className="font-medium">{t(title)}</p>
              <p className="text-sm text-muted-foreground">{t(text)}</p>
            </div>
            {open && href && (
              <Button render={<Link href={href} />} nativeButton={false} variant="secondary" className="h-control rounded-full px-5">
                {t(open)}
              </Button>
            )}
          </li>
        ))}
      </ol>
    </Panel>
  );
}

function Totals({ overview }: { overview: Overview }) {
  const { totals, days } = overview;
  return (
    <StatCards
      items={[
        {
          id: "plans",
          label: t("overview.plans"),
          icon: LayoutPanelLeft,
          value: number.format(totals.plans),
          help: t("overview.plans.help", { ready: number.format(totals.ready_plans), share: share(totals.ready_plans, totals.plans) }),
        },
        {
          id: "projects",
          label: t("overview.projects"),
          icon: Building2,
          value: number.format(totals.projects),
          help: t("overview.projects.help", { members: number.format(totals.members) }),
        },
        {
          id: "leads",
          label: t("overview.leads"),
          icon: UserRound,
          value: number.format(totals.leads),
          help: t("overview.leads.help", { booked: number.format(totals.booked_leads), share: share(totals.booked_leads, totals.leads) }),
        },
        {
          id: "visitors",
          label: t("overview.visitors"),
          icon: Eye,
          value: number.format(totals.visitors),
          help: t("overview.visitors.help", { visits: number.format(totals.visits), days }),
        },
      ]}
    />
  );
}

function LeadStatus({ rows }: { rows: Overview["leads_by_status"] }) {
  const motion = useChartMotion();
  const data = rows.map((row) => ({
    ...row,
    label: (LEAD_STATUS[row.key]?.label as string) ?? row.key,
    fill: `var(--color-${row.key})`,
  }));

  return (
    <Panel title={t("overview.leads.title")} text={t("overview.leads.text")}>
      {rows.length === 0 ? (
        <Nothing title={t("overview.leads.empty.title")} text={t("overview.leads.empty.text")} />
      ) : (
        <ChartContainer config={LEAD_STATUS} className="aspect-auto h-64 w-full">
          <BarChart data={data} layout="vertical" margin={{ left: 0, right: 16 }}>
            <XAxis type="number" hide allowDecimals={false} />
            <YAxis type="category" dataKey="label" tickLine={false} axisLine={false} width={96} />
            <ChartTooltip cursor={false} content={<ChartTooltipContent nameKey="key" hideLabel />} />
            <Bar dataKey="count" radius={999} barSize={18} {...motion}>
              {data.map((row) => <Cell key={row.key} fill={row.fill} />)}
            </Bar>
          </BarChart>
        </ChartContainer>
      )}
    </Panel>
  );
}
