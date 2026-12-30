"use client";

import { useEffect, useState, type ComponentType } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Activity as ActivityIcon, Armchair, Building2, ChartNoAxesColumn, Clapperboard, CloudSun, Compass, DoorOpen, Eye, Footprints, House, LayoutPanelLeft, MapPinned, Image as ImageIcon, Link as LinkIcon, Link2, MessageCircle, MousePointerClick, Palette, PhoneCall, Sun, UserRound, Users, Wind, X } from "lucide-react";
import { getActivity, type Activity, type Feature, type ShareAction } from "@/api";
import { cn } from "@/lib/utils";
import { t } from "@/messages";
import { HeaderSelect, HeaderSwitch } from "@/components/header-filters";
import { IconDot, IconHeading } from "@/components/icon-heading";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Progress, ProgressLabel, ProgressValue } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useMe } from "../auth/session";
import { findHome } from "../F4-F8/home";
import { lookedName } from "./looked";
import { addressOf, readView, startOf, PERIODS, type Period } from "./period";

type Visitor = Activity["most_active"][number];

const FEATURES: Feature[] = ["sunlight", "airflow", "weather", "vastu", "furniture", "colours", "floor_view", "area"];
const ACTIONS: ShareAction[] = ["walk_inside", "copy_link", "whatsapp", "pictures", "clip"];
type Icon = ComponentType<{ className?: string }>;
const FEATURE_ICON: Record<Feature, Icon> = {
  sunlight: Sun, airflow: Wind, weather: CloudSun, vastu: Compass, furniture: Armchair, colours: Palette, floor_view: Building2, area: MapPinned,
};
const ACTION_ICON: Record<ShareAction, Icon> = {
  walk_inside: Footprints, copy_link: LinkIcon, whatsapp: MessageCircle, pictures: ImageIcon, clip: Clapperboard,
};
const NO_FILTER = { homeId: "", memberId: "" };

/** `title`: an Agent opens this page as "My results", and sees only their own numbers. */
export function ActivityScreen({ title = t("activity.title") }: { title?: string }) {
  // The choices are in the address, so a refresh and a shared link show the same numbers.
  const { period, homeId, memberId } = readView(useSearchParams());
  const filter = { homeId, memberId };
  const router = useRouter();
  const pathname = usePathname();
  const show = (change: Partial<Filter & { period: Period }>) =>
    router.replace(pathname + addressOf({ period, ...filter, ...change }), { scroll: false });
  // Sends a visitor who is not signed in to /login. The API checks the role again.
  const { me, error: signInError, reload } = useMe();
  // The last answer stays on the screen until the next one is here, so a filter never moves the page.
  const [activity, setActivity] = useState<Activity | null>(null);
  const [error, setError] = useState("");
  const [answered, setAnswered] = useState("");
  const [attempt, setAttempt] = useState(0);
  const wanted = [period, homeId, memberId, attempt].join();
  // Not `me`: the same person arrives two times, first from memory and then from the API.
  const person = me?.id;

  useEffect(() => {
    if (!person) return;
    let current = true; // A slow answer to an older choice is ignored.
    getActivity({ since: startOf(period), homeId, memberId }).then(
      (next) => {
        if (!current) return;
        setActivity(next);
        setError("");
        setAnswered(wanted);
      },
      (cause) => {
        if (!current) return;
        setError(cause instanceof Error ? cause.message : t("activity.error"));
        setAnswered(wanted);
      },
    );
    return () => {
      current = false;
    };
  }, [person, period, homeId, memberId, wanted]);

  const problem = signInError || error;
  const updating = !!activity && answered !== wanted;

  return (
    <div className="mx-auto w-full max-w-content space-y-4 px-6 pt-2 pb-10">
      <div className="pb-2">
        <IconHeading
          icon={ActivityIcon}
          title={title}
          text={t("activity.text")}
          filters={
            activity && (
              <Filters
                activity={activity}
                period={period}
                onPeriod={(next) => show({ period: next })}
                filter={filter}
                onFilter={show}
                updating={updating}
              />
            )
          }
        />
      </div>

      {problem ? (
        <Alert variant="destructive">
          <AlertDescription className="space-y-3">
            <p>{problem}</p>
            <Button variant="outline" className="h-control rounded-full px-5" onClick={signInError ? reload : () => setAttempt(attempt + 1)}>
              {t("activity.retry")}
            </Button>
          </AlertDescription>
        </Alert>
      ) : !activity ? (
        <div role="status" aria-label={t("activity.loading")} className="space-y-4">
          <Skeleton className="h-control rounded-full" />
          <Skeleton className="h-32 rounded-2xl" />
          <Skeleton className="h-80 rounded-2xl" />
        </div>
      ) : activity.homes.length === 0 ? (
        <Nothing title={t("activity.empty.title")} text={t("activity.empty.text")} />
      ) : (
        // The parts with a steady height come first, so a filter does not move them.
        <div aria-busy={updating} className="space-y-4">
          <Totals activity={activity} />
          <div className="grid gap-4 lg:grid-cols-2">
            <Bars title={t("activity.features.title")} text={t("activity.features.text")} unit="clicks" rows={featureRows(activity)} />
            <Bars title={t("activity.actions.title")} text={t("activity.actions.text")} unit="clicks" rows={actionRows(activity)} />
            <Bars title={t("activity.rooms.title")} text={t("activity.rooms.text")} unit="clicks" rows={activity.rooms.map((room) => ({ id: room.name, icon: DoorOpen, label: room.name, count: room.clicks }))} />
            <Bars title={t("activity.homes.title")} text={t("activity.homes.text")} unit="opens" rows={activity.top_homes.map((home) => ({ id: home.id, icon: House, label: homeName(home), count: home.opens }))} />
            <Bars title={t("activity.units.title")} text={t("activity.units.text")} unit="opens" rows={(activity.top_units ?? []).map((unit) => ({ id: unit.id, icon: LayoutPanelLeft, label: unit.home_name ? `${unit.name}, ${unit.home_name}` : unit.name, count: unit.opens }))} />
          </div>
          {/* An Agent sees only their own numbers. The totals show them already. */}
          {activity.people.length > 1 && <Results results={activity.results} />}
          {activity.most_active.length > 0 ? (
            <MostActive visitors={activity.most_active} total={activity.visitors} />
          ) : (
            <Nothing title={t("activity.none.title")} text={t("activity.none.text")} />
          )}
        </div>
      )}
    </div>
  );
}

function Nothing({ title, text }: { title: string; text: string }) {
  return (
    <Empty className="panel">
      <EmptyHeader>
        <EmptyMedia variant="icon"><ChartNoAxesColumn /></EmptyMedia>
        <EmptyTitle>{title}</EmptyTitle>
        <EmptyDescription>{text}</EmptyDescription>
      </EmptyHeader>
    </Empty>
  );
}

type Filter = typeof NO_FILTER;

function Filters({ activity, period, onPeriod, filter, onFilter, updating }: {
  activity: Activity;
  period: Period;
  onPeriod: (period: Period) => void;
  filter: Filter;
  onFilter: (filter: Filter) => void;
  updating: boolean;
}) {
  const isFiltered = !!(filter.homeId || filter.memberId);

  return (
    <div role="group" aria-label={t("activity.filters")} className="flex w-full flex-wrap items-center gap-2 @4xl:flex-nowrap">
      {/* Beside the title it comes first, so the filters do not move when it appears. */}
      {isFiltered && (
        <Button
          variant="ghost"
          size="icon"
          className="size-control shrink-0 rounded-full @max-4xl:order-last"
          aria-label={t("activity.clear")}
          title={t("activity.clear")}
          onClick={() => onFilter(NO_FILTER)}
        >
          <X />
        </Button>
      )}
      <HeaderSwitch
        label={t("activity.period")}
        value={period}
        onValue={onPeriod}
        options={(Object.keys(PERIODS) as Period[]).map((id) => ({ value: id, label: t(`activity.period.${id}`) }))}
        loading={updating ? t("activity.updating") : undefined}
      />
      <HeaderSelect
        id="activity-home"
        label={t("activity.home")}
        icon={House}
        className="max-sm:flex-1 sm:w-44"
        value={filter.homeId}
        onValue={(homeId) => onFilter({ ...filter, homeId })}
        options={[
          { value: "", label: t("activity.home.all") },
          ...activity.homes.map((home) => ({ value: home.id, label: homeName(home) })),
        ]}
      />
      {/* An Agent sees only their own links, so there is nothing to choose. */}
      {activity.people.length > 1 && (
        <HeaderSelect
          id="activity-person"
          label={t("activity.person")}
          icon={Link2}
          className="max-sm:flex-1 sm:w-40"
          value={filter.memberId}
          onValue={(memberId) => onFilter({ ...filter, memberId })}
          options={[
            { value: "", label: t("activity.person.all") },
            ...activity.people.map((person) => ({ value: person.id, label: person.name })),
          ]}
        />
      )}
    </div>
  );
}

const homeName = (home: { id: string; name: string | null }) => home.name ?? findHome(home.id)?.name ?? home.id;
const totalClicks = (activity: Activity) => activity.features.reduce((sum, f) => sum + f.clicks, 0);

function Totals({ activity }: { activity: Activity }) {
  const items = [
    { id: "visitors", icon: Users, value: activity.visitors },
    { id: "opens", icon: Eye, value: activity.link_opens },
    { id: "clicks", icon: MousePointerClick, value: totalClicks(activity) },
    { id: "interested", icon: PhoneCall, value: activity.interested },
  ] as const;

  return (
    <dl className="grid grid-cols-2 gap-4 lg:grid-cols-4">
      {items.map((item) => (
        <div key={item.id} className="panel p-5">
          <dt className="flex items-center gap-3 text-sm">
            <IconDot icon={item.icon} />
            {t(`activity.${item.id}`)}
          </dt>
          <dd className="mt-3 text-4xl font-medium tracking-tight tabular-nums">{item.value}</dd>
          <dd className="mt-1 text-sm text-muted-foreground">{t(`activity.${item.id}.help`)}</dd>
        </div>
      ))}
    </dl>
  );
}

function PanelTitle({ title, text }: { title: string; text: string }) {
  return (
    <div className="space-y-1">
      <h2 className="text-xl">{title}</h2>
      <p className="text-sm text-muted-foreground">{text}</p>
    </div>
  );
}

function VisitorName({ visitor }: { visitor: Visitor }) {
  return (
    <div className="flex items-center gap-3">
      <IconDot icon={visitor.call === "none" ? UserRound : PhoneCall} />
      <div className="min-w-0">
      <span className="block">{visitor.name ?? t("activity.anonymous", { code: visitor.code })}</span>
      <span className="block text-muted-foreground">
        {t("activity.from", { home: homeName({ id: visitor.home_id, name: visitor.home_name }), person: visitor.owner ?? "" })}
      </span>
      </div>
    </div>
  );
}

function lookedAt({ looked, likes_first }: Visitor): string {
  if (!looked.length) return t("activity.looked.none");
  if (likes_first) return t("activity.looked.likes", { name: lookedName(looked[0]) });
  return t("activity.looked.opened", { names: looked.map(lookedName).join(", ") });
}
const callColour = (visitor: Visitor) => (visitor.call === "none" ? "text-muted-foreground" : "text-foreground");

function MostActive({ visitors, total }: { visitors: Visitor[]; total: number }) {
  return (
    <section className="panel flex flex-col gap-4 p-6">
      <PanelTitle
        title={t("activity.active.title")}
        text={t("activity.active.text", { shown: visitors.length, total })}
      />

      <div className="max-lg:hidden">
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead className="pl-0 font-normal text-muted-foreground">{t("activity.visitor")}</TableHead>
              <TableHead className="text-right font-normal text-muted-foreground">{t("activity.opens.short")}</TableHead>
              <TableHead className="text-right font-normal text-muted-foreground">{t("activity.clicks.short")}</TableHead>
              <TableHead className="pl-6 font-normal text-muted-foreground">{t("activity.looked")}</TableHead>
              <TableHead className="font-normal text-muted-foreground">{t("activity.call")}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {visitors.map((visitor) => (
              <TableRow key={visitor.code} className="hover:bg-transparent">
                <TableHead scope="row" className="h-auto py-3 pl-0 font-normal whitespace-normal"><VisitorName visitor={visitor} /></TableHead>
                <TableCell className="text-right tabular-nums">{visitor.opens}</TableCell>
                <TableCell className="text-right tabular-nums">{visitor.clicks}</TableCell>
                <TableCell className="pl-6 whitespace-normal">{lookedAt(visitor)}</TableCell>
                <TableCell className={callColour(visitor)}>{t(`activity.call.${visitor.call}`)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      {/* A narrow screen has no room for five columns, so each visitor is a small list. */}
      <ul className="divide-y divide-border lg:hidden">
        {visitors.map((visitor) => (
          <li key={visitor.code} className="space-y-1 py-4 text-sm first:pt-0 last:pb-0">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0"><VisitorName visitor={visitor} /></div>
              {visitor.call !== "none" && (
                <Badge variant="secondary" className="shrink-0">
                  {t(visitor.call === "booked" ? "activity.call.short.booked" : "activity.call.short")}
                </Badge>
              )}
            </div>
            <p>{t("activity.summary", { opens: visitor.opens, clicks: visitor.clicks })}</p>
            {visitor.looked.length > 0 && (
              <p className="text-muted-foreground">
                {lookedAt(visitor)}
              </p>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Every feature keeps its row, also with 0 clicks. */
const featureRows = ({ features }: Activity) =>
  FEATURES
    .map((id) => ({ id, icon: FEATURE_ICON[id], label: t(`activity.feature.${id}`), count: features.find((feature) => feature.id === id)?.clicks ?? 0 }))
    .sort((a, b) => b.count - a.count);

const actionRows = ({ actions }: Activity) =>
  ACTIONS
    .map((id) => ({ id, icon: ACTION_ICON[id], label: t(`activity.action.${id}`), count: actions.find((action) => action.id === id)?.clicks ?? 0 }))
    .sort((a, b) => b.count - a.count);

function Bars({ title, text, unit, rows }: {
  title: string;
  text: string;
  unit: "clicks" | "opens";
  rows: { id: string; icon: Icon; label: string; count: number }[];
}) {
  const most = Math.max(1, ...rows.map((row) => row.count));

  return (
    <section className="panel space-y-5 p-6">
      <PanelTitle title={title} text={text} />
      {rows.length === 0 && <p className="text-sm text-muted-foreground">{t("activity.bars.none")}</p>}
      {rows.map((row) => (
        <div key={row.id} className="flex items-center gap-4">
        <IconDot icon={row.icon} />
        <Progress
          value={row.count}
          max={most}
          getAriaValueText={() => t(`activity.count.${unit}`, { count: row.count })}
          className={cn(
            "min-w-0 flex-1 gap-2",
            "[&_[data-slot=progress-track]]:h-2 [&_[data-slot=progress-track]]:bg-surface-2",
            "[&_[data-slot=progress-indicator]]:rounded-full [&_[data-slot=progress-indicator]]:bg-chart-1 [&_[data-slot=progress-indicator]]:transition-none",
          )}
        >
          <ProgressLabel className="min-w-0 truncate font-normal">{row.label}</ProgressLabel>
          <ProgressValue className="text-foreground">{() => row.count}</ProgressValue>
        </Progress>
        </div>
      ))}
    </section>
  );
}

const PersonName = ({ name }: { name: string }) => (
  <span className="flex items-center gap-3">
    <IconDot icon={UserRound} />
    <span className="min-w-0 break-words">{name}</span>
  </span>
);

const COLUMNS = ["visitors", "opens", "interested", "booked"] as const;

function Results({ results }: { results: Activity["results"] }) {
  return (
    <section className="panel flex flex-col gap-4 p-6">
      <PanelTitle title={t("activity.results.title")} text={t("activity.results.text")} />

      <div className="max-lg:hidden">
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead className="pl-0 font-normal text-muted-foreground">{t("activity.results.person")}</TableHead>
              {COLUMNS.map((column) => (
                <TableHead key={column} className="text-right font-normal text-muted-foreground">{t(`activity.${column}`)}</TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {results.map((person) => (
              <TableRow key={person.id} className="hover:bg-transparent">
                <TableHead scope="row" className="h-auto py-3 pl-0 font-normal whitespace-normal">
                  <PersonName name={person.name} />
                </TableHead>
                {COLUMNS.map((column) => (
                  <TableCell key={column} className="text-right tabular-nums">{person[column]}</TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      <ul className="divide-y divide-border lg:hidden">
        {results.map((person) => (
          <li key={person.id} className="space-y-2 py-4 text-sm first:pt-0 last:pb-0">
            <PersonName name={person.name} />
            <dl className="grid grid-cols-2 gap-x-4 gap-y-1 sm:grid-cols-4">
              {COLUMNS.map((column) => (
                <div key={column} className="flex justify-between gap-2">
                  <dt className="text-muted-foreground">{t(`activity.${column}`)}</dt>
                  <dd className="tabular-nums">{person[column]}</dd>
                </div>
              ))}
            </dl>
          </li>
        ))}
      </ul>
    </section>
  );
}
