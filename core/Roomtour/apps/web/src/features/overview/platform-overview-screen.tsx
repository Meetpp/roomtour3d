"use client";

import Link from "next/link";
import { Building2, Banknote, CircleAlert, LayoutPanelLeft, UsersRound } from "lucide-react";
import { getPlatformOverview, type PlatformOverview } from "@/api";
import { t } from "@/messages";
import { money } from "@/features/F22/billing";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import type { ChartConfig } from "@/components/ui/chart";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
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
  useOverview,
} from "./parts";

/** Four kinds of the same thing: each series has a chart colour and its word in the legend. */
const TREND: ChartConfig = {
  people: { label: t("adminOverview.series.people"), color: "var(--chart-1)" },
  businesses: { label: t("adminOverview.series.businesses"), color: "var(--chart-2)" },
  plans: { label: t("adminOverview.series.plans"), color: "var(--chart-3)" },
  payments: { label: t("adminOverview.series.payments"), color: "var(--chart-4)" },
};

/** The state of a business request is a status, so it takes the status roles. */
const BUSINESS_STATUS: ChartConfig = {
  approved: { label: t("adminOverview.business.approved"), color: "var(--success)" },
  pending: { label: t("adminOverview.business.pending"), color: "var(--warning)" },
  rejected: { label: t("adminOverview.business.rejected"), color: "var(--destructive)" },
};

const ROLES = ["owner", "admin", "architect", "executive", "agent", "individual"];

/** The Overview of the whole platform, for the Room Tour 3D admin. */
export function PlatformOverviewScreen() {
  const { data, period, setPeriod, problem, retry, updating } = useOverview(getPlatformOverview);
  const pending = data?.totals.pending_businesses ?? 0;

  return (
    <div className="mx-auto w-full max-w-content space-y-4 px-6 pt-2 pb-10">
      <PageHeader
        title={t("adminOverview.title")}
        text={t("adminOverview.text")}
        filters={<PeriodSwitch period={period} onPeriod={setPeriod} updating={updating} />}
        action={
          <Button render={<Link href="/admin/approvals" />} nativeButton={false} className="h-control rounded-full px-5 max-sm:w-full">
            {pending ? t("adminOverview.review.count", { count: number.format(pending) }) : t("adminOverview.review")}
          </Button>
        }
      />

      {problem ? (
        <LoadError problem={problem} onRetry={retry} />
      ) : !data ? (
        <OverviewBody />
      ) : (
        <div aria-busy={updating} className="space-y-4">
          {data.plan_reading_problem && (
            <Alert>
              <CircleAlert className="text-warning" />
              <AlertDescription className="flex flex-wrap items-center gap-x-3">
                {t("adminOverview.reading")}
                <Link href="/admin/plan-reading" className="rounded-full text-accent hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
                  {t("adminOverview.reading.open")}
                </Link>
              </AlertDescription>
            </Alert>
          )}
          <Totals overview={data} />
          <Panel title={t("overview.trend.title")} text={t("adminOverview.trend.text", { days: data.days })}>
            {data.daily.every((day) => !day.people && !day.businesses && !day.plans && !day.payments) ? (
              <Nothing title={t("overview.trend.empty.title")} text={t("adminOverview.trend.empty.text")} />
            ) : (
              <TrendChart rows={data.daily} config={TREND} />
            )}
          </Panel>
          <div className="grid gap-4 lg:grid-cols-3">
            <Panel title={t("adminOverview.businesses.title")} text={t("adminOverview.businesses.text")}>
              {data.businesses_by_status.length === 0 ? (
                <Nothing title={t("adminOverview.businesses.empty.title")} text={t("adminOverview.businesses.empty.text")} />
              ) : (
                <Donut
                  rows={data.businesses_by_status}
                  config={BUSINESS_STATUS}
                  total={data.businesses_by_status.reduce((sum, row) => sum + row.count, 0)}
                  label={t("adminOverview.businesses")}
                />
              )}
            </Panel>
            <Panel title={t("overview.plans.title")} text={t("adminOverview.plans.text")}>
              {data.totals.plans === 0 ? (
                <Nothing title={t("overview.plans.empty.title")} text={t("adminOverview.plans.empty.text")} />
              ) : (
                <Donut rows={data.plans_by_status} config={PLAN_STATUS} total={data.totals.plans} label={t("overview.plans")} />
              )}
            </Panel>
            <Panel title={t("adminOverview.people.title")} text={t("adminOverview.people.text", { total: number.format(data.totals.people) })}>
              <RoleBars rows={data.people_by_role} roles={ROLES} total={data.totals.people} />
            </Panel>
          </div>
          <TopBusinesses rows={data.top_businesses} />
        </div>
      )}
    </div>
  );
}

function Totals({ overview }: { overview: PlatformOverview }) {
  const { totals, revenue, days } = overview;
  return (
    <StatCards
      items={[
        {
          id: "businesses",
          label: t("adminOverview.businesses"),
          icon: Building2,
          value: number.format(totals.businesses),
          help: t("adminOverview.businesses.help", { pending: number.format(totals.pending_businesses) }),
        },
        {
          id: "people",
          label: t("adminOverview.people"),
          icon: UsersRound,
          value: number.format(totals.people),
          help: t("adminOverview.people.help", { count: number.format(totals.new_people), days }),
        },
        {
          id: "plans",
          label: t("overview.plans"),
          icon: LayoutPanelLeft,
          value: number.format(totals.plans),
          help: t("overview.plans.help", { ready: number.format(totals.ready_plans), share: share(totals.ready_plans, totals.plans) }),
        },
        {
          id: "revenue",
          label: t("adminOverview.revenue"),
          icon: Banknote,
          value: money(revenue.amount, { code: revenue.currency, decimals: revenue.decimals }),
          help: [
            t("adminOverview.revenue.help", { count: number.format(totals.payments), days }),
            revenue.left_out > 0 && t("adminOverview.revenue.leftOut", { count: number.format(revenue.left_out) }),
          ]
            .filter(Boolean)
            .join(" · "),
        },
      ]}
    />
  );
}

function TopBusinesses({ rows }: { rows: PlatformOverview["top_businesses"] }) {
  return (
    <Panel title={t("adminOverview.top.title")} text={t("adminOverview.top.text")}>
      {rows.length === 0 ? (
        <Nothing title={t("adminOverview.businesses.empty.title")} text={t("adminOverview.businesses.empty.text")} />
      ) : (
        // A narrow screen scrolls the table inside its box, never the page.
        <div className="-mx-2 overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t("adminOverview.top.name")}</TableHead>
                <TableHead>{t("adminOverview.top.city")}</TableHead>
                <TableHead className="text-right">{t("overview.plans")}</TableHead>
                <TableHead className="text-right">{t("overview.leads")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => (
                <TableRow key={row.id}>
                  <TableCell className="max-w-56 truncate">
                    <Link href={`/admin/businesses/${row.id}`} className="rounded-full hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
                      {row.name}
                    </Link>
                  </TableCell>
                  <TableCell className="text-muted-foreground">{row.city}</TableCell>
                  <TableCell className="text-right tabular-nums">{number.format(row.plans)}</TableCell>
                  <TableCell className="text-right tabular-nums">{number.format(row.leads)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </Panel>
  );
}
