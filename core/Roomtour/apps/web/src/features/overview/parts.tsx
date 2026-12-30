"use client";

import { useEffect, useState, type ComponentType, type ReactNode } from "react";
import { Area, AreaChart, CartesianGrid, Cell, Label as ChartLabel, Pie, PieChart, XAxis, YAxis } from "recharts";
import { ChartNoAxesColumn, LayoutDashboard } from "lucide-react";
import type { OverviewCount } from "@/api";
import { t, type MessageKey } from "@/messages";
import { HeaderSwitch } from "@/components/header-filters";
import { IconDot, IconHeading } from "@/components/icon-heading";
import { roleIcon } from "@/components/role-icon";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  ChartContainer,
  ChartLegend,
  ChartLegendContent,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { readDuration } from "@/lib/motion";
import { usePrefersReducedMotion } from "../plan-to-home/parts/three/use-tokens";
import { useMe } from "../auth/session";

export const PERIODS = [7, 30, 90] as const;
export type Period = (typeof PERIODS)[number];

export const number = new Intl.NumberFormat();
export const percent = new Intl.NumberFormat(undefined, { style: "percent", maximumFractionDigits: 0 });
export const share = (part: number, whole: number) => (whole ? percent.format(part / whole) : "—");

/** "2026-12-25" is a day in the person's own zone, so it is read as local time, not UTC. */
const dayOf = (date: string) => {
  const [year, month, day] = date.split("-").map(Number);
  return new Date(year, month - 1, day);
};
const shortDay = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short" });
const longDay = new Intl.DateTimeFormat(undefined, { weekday: "short", day: "numeric", month: "long" });

/** A plan status is a status, so it takes the status roles. Reading is informational. */
export const PLAN_STATUS: ChartConfig = {
  ready: { label: t("overview.plan.ready"), color: "var(--success)" },
  check: { label: t("overview.plan.check"), color: "var(--warning)" },
  reading: { label: t("overview.plan.reading"), color: "var(--accent-3)" },
  failed: { label: t("overview.plan.failed"), color: "var(--destructive)" },
};

/** How long a chart draws in. No movement at all when the person asked for less motion. */
export function useChartMotion() {
  const reduced = usePrefersReducedMotion();
  const [duration] = useState(() => readDuration("--duration-slower"));
  return { isAnimationActive: !reduced && duration > 0, animationDuration: duration, animationEasing: "ease-out" as const };
}

/** Loads the numbers for the chosen period. The last answer stays on screen until the next one is here. */
export function useOverview<T>(load: (days: number) => Promise<T>) {
  const { me, error: signInError, reload } = useMe();
  const [period, setPeriod] = useState<Period>(30);
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState("");
  const [loadedFor, setLoadedFor] = useState("");
  const [attempt, setAttempt] = useState(0);
  const wanted = `${period}-${attempt}`;

  useEffect(() => {
    if (!me) return;
    let current = true; // A slow answer to an older period is ignored.
    load(period).then(
      (next) => {
        if (!current) return;
        setData(next);
        setError("");
        setLoadedFor(wanted);
      },
      (cause) => {
        if (!current) return;
        setError(cause instanceof Error ? cause.message : t("overview.error"));
        setLoadedFor(wanted);
      },
    );
    return () => {
      current = false;
    };
  }, [me, period, wanted, load]);

  return {
    data,
    period,
    setPeriod,
    problem: signInError || error,
    retry: signInError ? reload : () => setAttempt((n) => n + 1),
    updating: !!data && loadedFor !== wanted,
  };
}

export function PageHeader({ title, text, filters, action }: { title: string; text: string; filters?: ReactNode; action?: ReactNode }) {
  return (
    <div className="pb-2">
      <IconHeading icon={LayoutDashboard} title={title} text={text} filters={filters} action={action} />
    </div>
  );
}

export function PeriodSwitch({ period, onPeriod, updating }: { period: Period; onPeriod: (period: Period) => void; updating: boolean }) {
  return (
    <HeaderSwitch
      label={t("overview.period")}
      value={String(period)}
      onValue={(next) => onPeriod(Number(next) as Period)}
      options={PERIODS.map((days) => ({ value: String(days), label: t("overview.period.days", { days }) }))}
      loading={updating ? t("overview.updating") : undefined}
    />
  );
}

export function LoadError({ problem, onRetry }: { problem: string; onRetry: () => void }) {
  return (
    <Alert variant="destructive">
      <AlertDescription className="space-y-3">
        <p>{problem}</p>
        <Button variant="outline" className="h-control rounded-full px-5" onClick={onRetry}>
          {t("overview.retry")}
        </Button>
      </AlertDescription>
    </Alert>
  );
}

/** The shape of the numbers while they load. */
export function OverviewBody() {
  return (
    <div role="status" aria-label={t("overview.loading")} className="space-y-4">
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-40 rounded-2xl" />)}
      </div>
      <Skeleton className="h-96 rounded-2xl" />
      <div className="grid gap-4 lg:grid-cols-3">
        {Array.from({ length: 3 }, (_, i) => <Skeleton key={i} className="h-80 rounded-2xl" />)}
      </div>
    </div>
  );
}

/** The whole page while it loads. Both loading.tsx files use it. */
export function OverviewSkeleton() {
  return (
    <div className="mx-auto w-full max-w-content space-y-4 px-6 pt-2 pb-10">
      <div className="flex items-center gap-4 pb-2">
        <Skeleton className="size-14 shrink-0 rounded-2xl" />
        <div className="min-w-0 flex-1 space-y-2">
          <Skeleton className="h-9 w-48" />
          <Skeleton className="h-4 w-72 max-w-full" />
        </div>
      </div>
      <Skeleton className="h-control w-64 max-w-full rounded-full" />
      <OverviewBody />
    </div>
  );
}

export type StatCard = { id: string; label: string; icon: ComponentType<{ className?: string }>; value: string; help: string };

export function StatCards({ items }: { items: StatCard[] }) {
  return (
    <dl className="stagger grid grid-cols-2 gap-4 lg:grid-cols-4">
      {items.map((item, index) => (
        <div
          key={item.id}
          className="panel min-w-0 animate-[var(--animate-rise)] p-5"
          style={{ "--stagger-index": index } as React.CSSProperties}
        >
          <dt className="flex items-center gap-3 text-sm">
            <IconDot icon={item.icon} />
            {item.label}
          </dt>
          <dd className="mt-3 truncate text-4xl font-medium tracking-tight tabular-nums">{item.value}</dd>
          <dd className="mt-1 text-sm text-muted-foreground">{item.help}</dd>
        </div>
      ))}
    </dl>
  );
}

export function Panel({ title, text, children, className = "" }: { title: string; text: string; children: ReactNode; className?: string }) {
  return (
    <section className={`panel flex min-w-0 flex-col gap-4 p-5 ${className}`}>
      <div className="space-y-1">
        <h2 className="text-xl">{title}</h2>
        <p className="text-sm text-muted-foreground">{text}</p>
      </div>
      {children}
    </section>
  );
}

export function Nothing({ title, text }: { title: string; text: string }) {
  return (
    <Empty className="flex-1 border-0 p-6">
      <EmptyHeader>
        <EmptyMedia variant="icon"><ChartNoAxesColumn /></EmptyMedia>
        <EmptyTitle>{title}</EmptyTitle>
        <EmptyDescription>{text}</EmptyDescription>
      </EmptyHeader>
    </Empty>
  );
}

/** Each series has a chart colour and its word in the legend (DESIGN.md 2). */
export function TrendChart<Row extends { date: string }>({ rows, config }: { rows: Row[]; config: ChartConfig }) {
  const motion = useChartMotion();
  const keys = Object.keys(config);

  return (
    <ChartContainer config={config} className="aspect-auto h-72 w-full">
      <AreaChart data={rows} margin={{ left: 0, right: 8, top: 8 }}>
        <defs>
          {keys.map((key) => (
            <linearGradient key={key} id={`fill-${key}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="5%" stopColor={`var(--color-${key})`} stopOpacity={0.35} />
              <stop offset="95%" stopColor={`var(--color-${key})`} stopOpacity={0.02} />
            </linearGradient>
          ))}
        </defs>
        <CartesianGrid vertical={false} />
        <XAxis
          dataKey="date"
          tickLine={false}
          axisLine={false}
          tickMargin={8}
          minTickGap={24}
          tickFormatter={(date: string) => shortDay.format(dayOf(date))}
        />
        <YAxis tickLine={false} axisLine={false} width={32} allowDecimals={false} />
        <ChartTooltip
          cursor={false}
          content={
            <ChartTooltipContent
              indicator="dot"
              labelFormatter={(_, payload) => {
                const date = payload?.[0]?.payload?.date as string | undefined;
                return date ? longDay.format(dayOf(date)) : "";
              }}
            />
          }
        />
        {keys.map((key) => (
          <Area
            key={key}
            dataKey={key}
            type="monotone"
            stroke={`var(--color-${key})`}
            strokeWidth={2}
            fill={`url(#fill-${key})`}
            {...motion}
          />
        ))}
        <ChartLegend content={<ChartLegendContent />} />
      </AreaChart>
    </ChartContainer>
  );
}

/** A donut with the total in the middle, and the word and number of each part below it. */
export function Donut({ rows, config, total, label }: { rows: OverviewCount[]; config: ChartConfig; total: number; label: string }) {
  const motion = useChartMotion();
  const data = rows.map((row) => ({ ...row, fill: `var(--color-${row.key})` }));

  return (
    <>
      <ChartContainer config={config} className="mx-auto aspect-square h-52">
        <PieChart>
          <ChartTooltip cursor={false} content={<ChartTooltipContent nameKey="key" hideLabel />} />
          <Pie data={data} dataKey="count" nameKey="key" innerRadius={58} outerRadius={84} strokeWidth={4} paddingAngle={2} {...motion}>
            {data.map((row) => <Cell key={row.key} fill={row.fill} className="stroke-surface-1" />)}
            <ChartLabel
              content={({ viewBox }) =>
                viewBox && "cx" in viewBox ? (
                  <text x={viewBox.cx} y={viewBox.cy} textAnchor="middle" dominantBaseline="middle">
                    <tspan x={viewBox.cx} y={viewBox.cy} className="fill-foreground text-2xl font-medium">
                      {number.format(total)}
                    </tspan>
                    <tspan x={viewBox.cx} y={(viewBox.cy ?? 0) + 20} className="fill-muted-foreground text-xs">
                      {label}
                    </tspan>
                  </text>
                ) : null
              }
            />
          </Pie>
        </PieChart>
      </ChartContainer>
      {/* The word and the number of each part, so the colour never carries the meaning alone. */}
      <ul className="grid grid-cols-2 gap-2 text-sm">
        {rows.map((row) => (
          <li key={row.key} className="flex min-w-0 items-center gap-2">
            <span aria-hidden className="size-2.5 shrink-0 rounded-full" style={{ background: config[row.key]?.color }} />
            <span className="truncate text-muted-foreground">{config[row.key]?.label ?? row.key}</span>
            <span className="ml-auto tabular-nums">{number.format(row.count)}</span>
          </li>
        ))}
      </ul>
    </>
  );
}

/** One bar for each role, with its word and number. Roles with no one still show, at zero. */
export function RoleBars({ rows, roles, total }: { rows: OverviewCount[]; roles: string[]; total: number }) {
  const of = Object.fromEntries(rows.map((row) => [row.key, row.count]));
  return (
    <ul className="space-y-4">
      {roles.map((role) => {
        const count = of[role] ?? 0;
        const label = t(`overview.role.${role}` as MessageKey);
        return (
          <li key={role} className="flex items-center gap-4">
            <IconDot icon={roleIcon(role)} />
            <div className="min-w-0 flex-1 space-y-2">
            <div className="flex items-center justify-between text-sm">
              <span>{label}</span>
              <span className="tabular-nums text-muted-foreground">{number.format(count)}</span>
            </div>
            <Progress value={total ? (count / total) * 100 : 0} aria-label={label} />
            </div>
          </li>
        );
      })}
    </ul>
  );
}
