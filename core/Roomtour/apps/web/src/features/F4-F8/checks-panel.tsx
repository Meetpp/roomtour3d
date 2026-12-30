"use client";

import { useEffect, useState } from "react";
import { getClimate, type Climate, type Saved, type WeatherNow, type Feature } from "@/api";
import { CloudSun, Compass, MapPin, Sun as SunIcon, Wind } from "lucide-react";
import { t, type MessageKey } from "@/messages";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { Airflow } from "./airflow";
import { clock, directionName, monthName, rainfall, sentence, speed, sunLabel, sunSpans, temperature, type Units } from "./format";
import { openingsOf, roomsAt, sideBearing, wholeRooms, type Home, type Level, type Place } from "./home";
import { Choice, Extra, Extras, Group, Note, Segments, TimeSlider } from "./parts";
import type { Sky } from "./scene";
import { nowAt, sunAt, sunDates, type SunTimes } from "./sun";
import { toDirection, VASTU_RULES, type VastuRow } from "./vastu";

export type Check = "sun" | "air" | "weather" | "vastu";
export const TRACK = { sun: "sunlight", air: "airflow", weather: "weather", vastu: "vastu" } satisfies Record<Check, Feature>;
const ICONS = { sun: SunIcon, air: Wind, weather: CloudSun, vastu: Compass };
export type WeatherState = { kind: "loading" } | { kind: "ready"; answer: Saved<WeatherNow> } | { kind: "error"; message: string };

export function ChecksPanel(props: {
  home: Home;
  level: Level;
  northDeg: number;
  place: Place;
  units: Units;
  check: Check;
  onCheck: (check: Check) => void;
  onAddress: () => void;
  date: string;
  minutes: number;
  onTime: (date: string, minutes: number) => void;
  sunNow: { azimuth: number; altitude: number };
  sunTimes: Map<string, SunTimes>;
  airflow: Map<string, Airflow>;
  closed: ReadonlySet<string>;
  onToggleOpening: (id: string) => void;
  weather: WeatherState;
  onRetryWeather: () => void;
  look: Sky | "current";
  onLook: (look: Sky | "current") => void;
  vastu: VastuRow[];
  vastuHidden: boolean;
}) {
  const { check, onCheck, place, vastuHidden } = props;
  return (
    <div className="space-y-4">
      <div className="flex min-h-control flex-wrap items-center justify-between gap-x-3">
        <h2 className="text-lg">{t("checks.title")}</h2>
        {/* The address itself stands below the name of the home. */}
        {!place.example && (
          <button type="button" onClick={props.onAddress}
            className="inline-flex min-h-control items-center rounded-sm text-sm text-accent hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
            {t("checks.address")}
          </button>
        )}
      </div>
      <Choice label={t("checks.choice")} columns={2} value={check} onChange={onCheck}
        options={(["sun", "air", "weather", "vastu"] as const).map((value) => {
          const Icon = ICONS[value];
          return { value, label: t(`${value}.title`), track: TRACK[value], icon: <Icon aria-hidden /> };
        })} />
      {place.example && (
        <div className="space-y-3 rounded-2xl bg-warning/10 p-4 text-sm">
          <p className="flex items-start gap-2">
            <MapPin aria-hidden className="mt-0.5 size-4 shrink-0 text-warning" />
            <span><span className="font-medium">{place.name}.</span> {t("checks.example")}</span>
          </p>
          <Button variant="secondary" className="h-control rounded-full" onClick={props.onAddress}>{t("checks.setAddress")}</Button>
        </div>
      )}
      {/* A new key plays the short entrance when the check changes. */}
      <section key={check} aria-label={t(`${check}.title`)} className="animate-[var(--animate-fade-in)] space-y-4">
        {check === "vastu" && <Note>{t(vastuHidden ? "vastu.hidden" : "vastu.text")}</Note>}
        {check === "sun" && <Sun {...props} />}
        {check === "air" && <Air {...props} />}
        {check === "weather" && <Weather {...props} />}
        {check === "vastu" && !vastuHidden && <Vastu rows={props.vastu} />}
      </section>
    </div>
  );
}

type Props = Parameters<typeof ChecksPanel>[0];

/** The bar is full at 12 hours. */
const FULL_DAY = 720;

function Sun({ level, place, date, minutes, onTime, sunNow, sunTimes }: Props) {
  const days = sunDates(Number(date.slice(0, 4)));
  const selected = (Object.keys(days) as (keyof typeof days)[]).find((k) => days[k] === date) ?? null;
  const rooms = wholeRooms(level).map(({ room, parts }) => ({
    room,
    // An L shape has the sun of its best part.
    sun: parts.map((part) => sunTimes.get(part.id)!).reduce((most, one) => (one.minutes > most.minutes ? one : most)),
  }));
  const sunny = rooms.filter(({ sun }) => sun.minutes > 0).sort((a, b) => b.sun.minutes - a.sun.minutes);
  const dark = rooms.filter(({ sun }) => sun.minutes <= 0);
  return (
    <>
      <div className="space-y-2">
        <TimeSlider minutes={minutes} onChange={(m) => onTime(date, m)} />
        <Note>
          {sunNow.altitude > 0
            ? t("sun.position", { direction: directionName(toDirection(sunNow.azimuth)), altitude: Math.round(sunNow.altitude) })
            : t("sun.below")}
        </Note>
      </div>
      <div className="space-y-2">
        <Label htmlFor="sun-date">{t("sun.date")}</Label>
        <div className="flex items-center gap-2">
          <Input id="sun-date" type="date" required value={date} min="1950-01-01" max="2100-12-31" className="h-control min-w-0 flex-1"
            onChange={(e) => e.target.validity.valid && onTime(e.target.value, minutes)} />
          <Button variant="outline" className="h-control rounded-full" onClick={() => { const n = nowAt(place.timezone); onTime(n.date, n.minutes); }}>
            {t("sun.now")}
          </Button>
        </div>
        <Segments label={t("sun.season")} value={selected} onChange={(k) => onTime(days[k], minutes)} options={[
          { value: "june", label: t("sun.june") }, { value: "equinox", label: t("sun.equinox") }, { value: "december", label: t("sun.december") },
        ]} />
      </div>
      <Group title={t("sun.hours")} estimate>
        {sunny.length > 0 && (
          <ul className="space-y-4">
            {sunny.map(({ room, sun }) => (
              <li key={room.id} className="space-y-1.5 text-sm">
                <div className="flex justify-between gap-3">
                  <span className="min-w-0 break-words">{room.name}</span>
                  <span className="shrink-0 font-medium tabular-nums">{t("sun.hourCount", { hours: (sun.minutes / 60).toFixed(1) })}</span>
                </div>
                <span aria-hidden className="block h-1.5 overflow-hidden rounded-full bg-surface-3">
                  <span className="block h-full rounded-full bg-accent" style={{ width: `${Math.min(100, (sun.minutes / FULL_DAY) * 100)}%` }} />
                </span>
                <p className="flex flex-wrap justify-between gap-x-3 text-muted-foreground">
                  <span>{sunLabel(sun)}</span><span className="tabular-nums">{sunSpans(sun)}</span>
                </p>
              </li>
            ))}
          </ul>
        )}
        {dark.length > 0 && (
          <div className="rounded-2xl bg-surface-2 p-3 text-sm">
            <p className="font-medium">{t("sun.none")}</p>
            <p className="text-muted-foreground">{dark.map(({ room }) => room.name).join(", ")}</p>
          </div>
        )}
        <Note>{t("sun.note")}</Note>
      </Group>
    </>
  );
}

const AIR_LOOK = { good: "bg-success/15 text-success", medium: "bg-warning/15 text-warning", low: "bg-destructive/15 text-destructive" };

const SCORES = ["good", "medium", "low"] as const;

function Air({ home, level, northDeg, airflow, closed, onToggleOpening, weather, units }: Props) {
  const wind = weather.kind === "ready" ? weather.answer.data : null;
  // One row for each window and door, in the first room that it belongs to.
  const seen = new Set<string>();
  const rooms = wholeRooms(level).map(({ room, parts }) => {
    const scores = parts.map((part) => airflow.get(part.id)!);
    return { room, score: SCORES.find((one) => scores.includes(one))! };
  }).sort((a, b) => SCORES.indexOf(a.score) - SCORES.indexOf(b.score));
  const openings = level.rooms.flatMap((r) => openingsOf(level, r, home.sharedSides)
    .filter((o) => o.kind !== "passage" && !seen.has(o.id) && seen.add(o.id)).map((o) => ({ o, r })));
  return (
    <>
      <Note>
        {wind
          ? t("air.wind", { speed: speed(wind.windKmh, units), direction: directionName(toDirection(wind.windFromDeg)) })
          : t("air.noWind")}
      </Note>
      <Group title={t("air.score")} estimate>
        <ul className="divide-y divide-border">
          {rooms.map(({ room, score }) => (
            <li key={room.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
              <span className="min-w-0 break-words">{room.name}</span>
              <Badge className={AIR_LOOK[score]}>{t(`air.${score}`)}</Badge>
            </li>
          ))}
        </ul>
      </Group>
      <Extras>
        <Extra title={t("air.openings")}>
            <ul className="divide-y divide-border">
              {openings.map(({ o, r }) => {
                const other = roomsAt(level, o).find((x) => x.id !== r.id);
                const name = o.kind === "window"
                  ? t("air.window", { direction: directionName(toDirection(sideBearing(o.side, northDeg))) })
                  : o.main || !other ? t("air.mainDoor") : t("air.door", { room: other.name });
                return (
                  <li key={o.id} className="flex items-center justify-between gap-3 py-2">
                    <Label htmlFor={`open-${o.id}`} className="flex-col items-start gap-0.5 font-normal">
                      {name}<span className="text-muted-foreground">{r.name}</span>
                    </Label>
                    <span className="flex items-center gap-2 text-muted-foreground">
                      {closed.has(o.id) ? t("air.closed") : t("air.open")}
                      <Switch id={`open-${o.id}`} checked={!closed.has(o.id)} onCheckedChange={() => onToggleOpening(o.id)} />
                    </span>
                  </li>
                );
              })}
            </ul>
        </Extra>
        <Extra title={t("air.how")}>
          {SCORES.map((k) => <Note key={k}>{t(`air.${k}`)}: {t(`air.why.${k}`)}</Note>)}
        </Extra>
      </Extras>
    </>
  );
}

function Weather({ place, units, weather, onRetryWeather, look, onLook }: Props) {
  const now = weather.kind === "ready" ? weather.answer.data : null;
  const minutes = now ? Number(now.time.slice(11, 13)) * 60 + Number(now.time.slice(14, 16)) : 0;
  // "Sunny" is wrong when the sun is down.
  const night = !!now && sunAt(place, now.time.slice(0, 10), minutes).altitude <= 0;
  return (
    <>
      {weather.kind === "loading" && <Skeleton className="h-16 w-full" />}
      {weather.kind === "error" && (
        <Alert variant="destructive">
          <AlertDescription>
            {weather.message}
            <Button variant="outline" className="mt-2 rounded-full" onClick={onRetryWeather}>{t("weather.retry")}</Button>
          </AlertDescription>
        </Alert>
      )}
      {now && weather.kind === "ready" && (
        <div className="space-y-1 rounded-2xl bg-surface-2 p-4 text-sm">
          <p className="flex flex-wrap items-baseline justify-between gap-x-3">
            <span className="text-3xl font-medium tabular-nums">{temperature(now.temperatureC, units)}</span>
            <span className="text-base">{t(night && now.sky === "sunny" ? "weather.clear" : `weather.${now.sky}`)}</span>
          </p>
          <p>{t("weather.wind", { speed: speed(now.windKmh, units), direction: directionName(toDirection(now.windFromDeg)) })}</p>
          <p className="text-muted-foreground">{t("weather.dataTime", { time: `${clock(minutes)}, ${now.time.slice(0, 10)}` })}</p>
          {weather.answer.stale && <Note>{t("weather.stale")}</Note>}
        </div>
      )}
      <Group title={t("weather.show")}>
        <Choice label={t("weather.show")} columns={2} value={look} onChange={onLook} options={(now ? ["current", "sunny", "cloudy", "rain"] as const : ["sunny", "cloudy", "rain"] as const)
          .map((value) => ({ value, label: t(`weather.${value}`) }))} />
      </Group>
      <Year key={`${place.lat},${place.lon}`} place={place} units={units} />
      <Note>
        <a className="text-accent hover:underline" href="https://open-meteo.com/" target="_blank" rel="noreferrer">{t("weather.source")}</a>
      </Note>
    </>
  );
}

function Year({ place: { lat, lon }, units }: { place: Place; units: Units }) {
  const [state, setState] = useState<{ climate?: Climate; error?: string }>({});
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let on = true;
    getClimate(lat, lon).then(
      (a) => on && setState({ climate: a.data }),
      (e: Error) => on && setState({ error: e.message }),
    );
    return () => { on = false; };
  }, [lat, lon, attempt]);

  if (state.error) {
    return (
      <Alert variant="destructive">
        <AlertDescription>
          {state.error}
          <Button variant="outline" className="mt-2 rounded-full" onClick={() => { setState({}); setAttempt((n) => n + 1); }}>{t("weather.retry")}</Button>
        </AlertDescription>
      </Alert>
    );
  }
  if (!state.climate) return <Skeleton className="h-40 w-full" />;
  const { months, firstYear, lastYear } = state.climate;
  const top = (value: (m: Climate["months"][number]) => number) =>
    monthName(months.reduce((a, b) => (value(b) > value(a) ? b : a)).month, "long");
  return (
    <Group title={t("weather.year")}>
      <p className="text-sm text-muted-foreground">
        {t("weather.summary", { hot: top((m) => m.highC), cold: top((m) => -m.lowC), wet: top((m) => m.rainMm) })}
      </p>
      <Extras>
        <Extra title={t("weather.months")}>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t("weather.month")}</TableHead>
                <TableHead className="text-right">{t("weather.day")}</TableHead>
                <TableHead className="text-right">{t("weather.night")}</TableHead>
                <TableHead className="text-right">{t("weather.rain")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {months.map((m) => (
                <TableRow key={m.month}>
                  <TableCell>{monthName(m.month)}</TableCell>
                  <TableCell className="text-right tabular-nums">{temperature(m.highC, units)}</TableCell>
                  <TableCell className="text-right tabular-nums">{temperature(m.lowC, units)}</TableCell>
                  <TableCell className="text-right tabular-nums">{rainfall(m.rainMm, units)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <Note>{t("weather.years", { first: firstYear, last: lastYear })}</Note>
        </Extra>
      </Extras>
    </Group>
  );
}

const VASTU_LOOK = { match: "default", noMatch: "destructive", noRule: "secondary", notFound: "outline" } as const;

const VASTU_WORD = { match: "vastu.match", noMatch: "vastu.noMatchShort", noRule: "vastu.noRule", notFound: "vastu.notFoundShort" } as const;

function Vastu({ rows }: { rows: VastuRow[] }) {
  const names = (list: (typeof VASTU_RULES)["kitchen"]["good"]) => list.map(directionName).join(", ");
  return (
    <>
      <Accordion multiple className="border-t border-border">
        {rows.map((row) => {
          const rule = VASTU_RULES[row.item];
          return (
            <AccordionItem key={row.id} value={row.id}>
              <AccordionTrigger className="min-h-control items-center gap-2 py-3 font-normal hover:no-underline">
                <span className="min-w-0 flex-1 space-y-0.5">
                  <span className="block break-words">
                    {row.name || t(`vastu.item.${row.item}`)}
                    {row.level && <span className="text-muted-foreground"> · {row.level}</span>}
                  </span>
                  {row.result !== "notFound" && (
                    <span className="block text-muted-foreground">
                      {row.direction
                        ? t(row.item === "mainDoor" ? "vastu.faces" : "vastu.isIn", { direction: directionName(row.direction) })
                        : t("vastu.centre")}
                    </span>
                  )}
                </span>
                <Badge variant={VASTU_LOOK[row.result]} className={row.result === "match" ? "bg-success/15 text-success" : undefined}>{t(VASTU_WORD[row.result])}</Badge>
              </AccordionTrigger>
              <AccordionContent className="h-auto space-y-3 pb-4 [&_p:not(:last-child)]:mb-0">
                <p className="text-muted-foreground">
                  {t("vastu.good", { directions: names(rule.good) })}{" "}
                  {rule.bad.length > 0 && t("vastu.bad", { directions: names(rule.bad) })}
                </p>
                {row.result === "noMatch" && (
                  <>
                    <p><span className="font-medium">{t("vastu.why")}</span> {t(`vastu.why.${row.item}.${row.direction}` as MessageKey)}</p>
                    <div className="space-y-1">
                      <p className="font-medium">{t("vastu.fix")}</p>
                      <ul className="list-disc space-y-1 pl-5 text-muted-foreground">
                        {[1, 2, 3].map((n) => <li key={n}>{t(`vastu.fix.${row.item}.${n}` as MessageKey)}</li>)}
                        <li>{t("vastu.move", { directions: names(rule.good) })}</li>
                      </ul>
                    </div>
                  </>
                )}
                {row.result === "notFound" && row.item === "prayer" && <p>{t("vastu.addPrayer")}</p>}
              </AccordionContent>
            </AccordionItem>
          );
        })}
      </Accordion>
      <Note>{sentence(t("vastu.note"))} {t("vastu.belief")}</Note>
    </>
  );
}
