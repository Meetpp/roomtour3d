"use client";

import dynamic from "next/dynamic";
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { EqualNot, GitCompareArrows } from "lucide-react";
import { getRates, type Rates, type Saved } from "@/api";
import { Choice, SearchChoice } from "@/components/choice";
import { Badge } from "@/components/ui/badge";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatArea, saveSettings, useCurrencies, useSettings, type Settings } from "@/features/architect-panel/settings";
import { errorText } from "@/features/auth/session";
import { FloorPlan } from "@/features/plan-to-home/parts/floor-plan";
import { LoadError } from "@/features/F19/parts";
import { directionName, length, money, sentence, sunSpans } from "@/features/F4-F8/format";
import { en } from "@/i18n/en";
import { cn } from "@/lib/utils";
import { t as say } from "@/messages";
import { drawingOf, sameScale } from "./drawing";
import { compareUnits, isHidden, markOf, type Building, type FactGroup, type Mark, type Value } from "./facts";

const t = en.compare;
const Loading3d = () => <Skeleton role="status" aria-label={t.loading3d} className="h-80 w-full rounded-2xl sm:h-112" />;
// The 3D view is large, and it exists only in the browser.
const Compare3d = dynamic(() => import("./compare-3d").then((m) => m.Compare3d), { ssr: false, loading: Loading3d });

/** A building in the boxes. Its plans come later, only for the units that the buyer selects. */
export type Choices = { id: string; name: string; units: { id: string; name: string; floor: number | null }[] };
/** A place in the boxes. An empty `unit`: not selected yet. */
export type Spot = { building: string; unit: string };
export type Pair = { building: Building; names: [string, string] };

/**
 * The buyer selects two units, of one building or of two buildings of the same builder, and sees
 * their facts next to each other. `load` brings the plans, and it stays the same function.
 */
export function CompareUnits({ buildings, load }: { buildings: Choices[]; load: (a: Spot, b: Spot) => Promise<Pair> }) {
  const [chosen, setChosen] = useState<[Spot, Spot]>(() => {
    const start = { building: buildings[0].id, unit: "" };
    return [start, start];
  });
  const [first, second] = chosen;
  const ready = !!first.unit && !!second.unit;
  // The pair from before stays on the screen until the new one is here, so nothing jumps.
  const [pair, setPair] = useState<{ of: [Spot, Spot]; pair: Pair } | null>(null);
  const [failed, setFailed] = useState<{ of: [Spot, Spot]; text: string } | null>(null);
  const [tries, setTries] = useState(0);
  const error = failed?.of === chosen ? failed.text : "";
  const loading = ready && pair?.of !== chosen && !error;

  useEffect(() => {
    if (!ready) return;
    let here = true;
    load(...chosen).then(
      (found) => here && setPair({ of: chosen, pair: found }),
      (cause) => here && setFailed({ of: chosen, text: errorText(cause) }),
    );
    return () => {
      here = false;
    };
  }, [ready, chosen, load, tries]);

  return (
    <div className="space-y-6">
      <div className={cn("grid grid-cols-2 gap-3", buildings.length > 1 ? "max-w-2xl" : "max-w-md")}>
        <UnitChoice names={[t.firstBuilding, t.first]} buildings={buildings} value={first} other={second} onChange={(spot) => setChosen([spot, second])} />
        <UnitChoice names={[t.secondBuilding, t.second]} buildings={buildings} value={second} other={first} onChange={(spot) => setChosen([first, spot])} />
      </div>
      {ready && error ? (
        <LoadError text={error} retry={() => {
          setFailed(null);
          setTries(tries + 1);
        }} />
      ) : ready && pair ? (
        <>
          {loading && (
            <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
              <Spinner aria-hidden />
              {t.opening}
            </p>
          )}
          <Comparison {...pair.pair} />
        </>
      ) : ready ? (
        <div role="status" aria-label={t.opening} className="space-y-6">
          <div className="grid gap-3 sm:grid-cols-2">
            <Skeleton className="h-72 rounded-2xl" />
            <Skeleton className="h-72 rounded-2xl" />
          </div>
          <Skeleton className="h-96 rounded-2xl" />
        </div>
      ) : (
        <Empty className="border border-border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <GitCompareArrows />
            </EmptyMedia>
            <EmptyTitle>{t.emptyTitle}</EmptyTitle>
            <EmptyDescription>{t.emptyText}</EmptyDescription>
          </EmptyHeader>
        </Empty>
      )}
    </div>
  );
}

function Comparison({ building, names }: Pair) {
  const groups = useMemo(() => compareUnits(building, names), [building, names]);
  if (!groups) return null;
  return (
    <>
      <Plans building={building} chosen={names} />
      {building.units.every(({ levels }) => levels.length) && (
        <WhenNear waiting={<Loading3d />}>
          <Compare3d building={building} />
        </WhenNear>
      )}
      <Facts building={building} chosen={names} groups={groups} />
    </>
  );
}

/** A 3D view that nobody scrolls to costs nothing. */
function WhenNear({ waiting, children }: { waiting: ReactNode; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    if (!box.current) return;
    const watch = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && setNear(true), { rootMargin: "200px" });
    watch.observe(box.current);
    return () => watch.disconnect();
  }, []);
  return near ? children : <div ref={box}>{waiting}</div>;
}

function UnitChoice({ names: [buildingLabel, label], buildings, value, other, onChange }: {
  /** The labels of the two boxes. */
  names: [string, string];
  buildings: Choices[];
  value: Spot;
  other: Spot;
  onChange: (spot: Spot) => void;
}) {
  const id = useId();
  const building = buildings.find((one) => one.id === value.building) ?? buildings[0];
  return (
    <div className="min-w-0 space-y-3">
      {buildings.length > 1 && (
        <div className="space-y-2">
          <Label htmlFor={id}>{buildingLabel}</Label>
          <Choice
            id={id}
            value={building.id}
            onValue={(next) => onChange({ building: next, unit: "" })}
            options={buildings.map((one) => ({ value: one.id, label: one.name }))}
          />
        </div>
      )}
      <UnitSelect label={label} building={building} value={value.unit} other={other.unit} onChange={(unit) => onChange({ building: building.id, unit })} />
    </div>
  );
}

function UnitSelect({ label, building, value, other, onChange }: {
  label: string;
  building: Choices;
  value: string;
  /** The unit in the other box. A unit cannot stand next to itself. */
  other: string;
  onChange: (id: string) => void;
}) {
  const id = useId();
  const floors = [...new Set(building.units.map((unit) => unit.floor))]
    .sort((a, b) => (a ?? Infinity) - (b ?? Infinity));
  return (
    <div className="min-w-0 space-y-2">
      <Label htmlFor={id}>{label}</Label>
      <Choice
        id={id}
        value={value}
        onValue={onChange}
        options={[
          { value: "", label: t.choose },
          ...floors.flatMap((floor) =>
            building.units
              .filter((unit) => unit.floor === floor)
              .map((unit) => ({ value: unit.id, label: unit.name, disabled: unit.id === other, group: floor === null ? t.noFloor : t.floorName(floor) })),
          ),
        ]}
      />
    </div>
  );
}

/** The plans of both units, above their facts. */
function Plans({ building, chosen }: { building: Building; chosen: [string, string] }) {
  const { unit } = useSettings();
  const homes = useMemo(
    () => chosen.map((no) => drawingOf(building.units.find((one) => one.no === no)!)),
    [building, chosen],
  );
  const widths = sameScale(homes);

  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        {homes.map((home, index) => (
          <figure key={index} className="panel flex min-w-0 flex-col gap-3 p-4">
            <figcaption className="truncate font-medium">{chosen[index]}</figcaption>
            {home ? (
              <div style={{ width: widths[index] }}>
                {/* The drawing writes the areas in m² only. For a person who uses square feet, the table has them. */}
                <FloorPlan home={home} className={cn("h-auto", unit === "ft" && "[&_text+text]:hidden")} />
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">{t.noPlan}</p>
            )}
          </figure>
        ))}
      </div>
      {homes.every(Boolean) && <p className="text-sm text-muted-foreground">{t.sameScale}</p>}
    </div>
  );
}

function Facts({ building, chosen, groups }: { building: Building; chosen: [string, string]; groups: FactGroup[] }) {
  const { unit } = useSettings();
  // A real plan has no price yet. Without a price, a currency changes nothing.
  const hasPrices = building.units.some(({ price }) => price !== null);
  const prices = usePrices(building.currency, hasPrices);
  const [onlyDifferent, setOnlyDifferent] = useState(false);
  const switchId = useId();
  const currencyId = useId();

  const write = (value: Value | null) => textOf(value, { unit, price: prices.show, floors: building.floors });
  const written = groups.map((group) => ({
    ...group,
    facts: group.facts.map(({ name, values }) => {
      const texts = values.map(write);
      return { name, texts, mark: markOf(texts[0], texts[1]) };
    }),
  }));
  const count = (mark: Mark) => written.flatMap((group) => group.facts).filter((fact) => fact.mark === mark).length;
  const shown = written
    .map((group) => ({ ...group, facts: group.facts.filter(({ mark }) => !isHidden(mark, onlyDifferent)) }))
    .filter((group) => group.facts.length);

  return (
    <div className="animate-[var(--animate-rise)] space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
        <div className="min-w-0">
          <Label htmlFor={switchId} className="h-10 w-fit cursor-pointer">
            <Switch id={switchId} checked={onlyDifferent} onCheckedChange={setOnlyDifferent} />
            {t.onlyDifferent}
          </Label>
          {/* Right below the switch: the rows that go away can be outside the window. */}
          <p aria-live="polite" className="text-sm text-muted-foreground">
            {onlyDifferent
              ? t.hidden(count("same"))
              : t.count(count("different"), count("same"), count("unknown"))}
          </p>
        </div>
        {hasPrices && (
          <div className="space-y-2">
            <Label htmlFor={currencyId}>
              {t.currency}
              {prices.loading && <Spinner />}
            </Label>
            <SearchChoice
              id={currencyId}
              value={prices.currency}
              onValue={prices.choose}
              options={prices.options.map(([code, name]) => ({ value: code, label: name ? `${code} – ${name}` : code }))}
              className="sm:w-64"
            />
          </div>
        )}
      </div>

      {prices.error && <LoadError text={say("price.failed", { message: prices.error })} retry={prices.retry} />}

      {/* No sideways scroll here: the text wraps. So the names of the units can stay at the top. */}
      <div className="panel [&>[data-slot=table-container]]:overflow-visible">
        <Table className="table-fixed">
          <TableHeader className="[&_tr]:border-0">
            <TableRow className="hover:bg-transparent">
              {[t.fact, ...chosen].map((text, index) => (
                <TableHead
                  key={text}
                  scope="col"
                  className={cn(
                    "sticky top-0 z-10 h-12 bg-surface-1 px-2 first:rounded-tl-2xl first:pl-3 last:rounded-tr-2xl sm:px-5 sm:first:pl-5",
                    // The line of a table row does not stay with a sticky cell, so the cell draws its own.
                    "after:absolute after:inset-x-0 after:bottom-0 after:h-px after:bg-border",
                    index ? "py-2 text-base whitespace-normal" : "font-normal text-muted-foreground",
                  )}
                >
                  {/* The name of a plan can be long. The boxes and the drawings above show it too. */}
                  <span className="line-clamp-3 break-words">{text}</span>
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          {shown.map((group) => (
            <TableBody key={group.id} className="not-last:[&_tr:last-child]:border-b">
              <TableRow className="hover:bg-transparent">
                <TableHead scope="rowgroup" colSpan={3} className="h-auto px-3 pt-6 pb-2 whitespace-normal sm:px-5">
                  <span className="flex flex-wrap items-center gap-2">
                    {t.groups[group.id]}
                    {group.estimate && <Badge variant="secondary">{en.shared.estimate}</Badge>}
                  </span>
                </TableHead>
              </TableRow>
              {/* A plan can have two rooms with the same name, so the name is no key. */}
              {group.facts.map(({ name, texts, mark }, at) => (
                <TableRow key={at} className="hover:bg-transparent">
                  <TableHead scope="row" className="h-auto py-3 pr-2 pl-3 align-top font-normal whitespace-normal text-muted-foreground sm:px-5">
                    <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      {keepTogether(name)}
                      {mark === "different" && (
                        <Badge variant="outline">
                          <EqualNot aria-hidden />
                          {t.different}
                        </Badge>
                      )}
                    </span>
                  </TableHead>
                  {texts.map((text, side) => (
                    <TableCell
                      key={side}
                      className={cn(
                        "px-2 py-3 align-top whitespace-normal tabular-nums sm:px-5",
                        mark === "different" ? "font-medium" : "text-muted-foreground",
                      )}
                    >
                      {keepTogether(text ?? t.notAvailable)}
                    </TableCell>
                  ))}
                </TableRow>
              ))}
            </TableBody>
          ))}
        </Table>
        {!shown.length && <p className="px-3 py-6 text-sm text-muted-foreground sm:px-5">{t.allSame}</p>}
      </div>

      <div className="space-y-1 text-sm text-muted-foreground">
        {prices.converted && (
          <p>
            {t.converted(building.currency)}{" "}
            {prices.converted.stale && `${say("price.saved")} `}
            <a className="text-accent hover:underline" href="https://www.exchangerate-api.com" target="_blank" rel="noreferrer">
              {say("price.source", {
                date: new Date(prices.converted.data.updated * 1000).toLocaleDateString("en", { dateStyle: "medium" }),
              })}
            </a>
          </p>
        )}
        {t.notes(building.units.some(({ of }) => of) ? null : (building.place?.name ?? null)).map((note) => <p key={note}>{note}</p>)}
      </div>
    </div>
  );
}

/** On a phone, a line never breaks inside "5.60 m", "8:55 AM" or "21 June". */
const keepTogether = (text: string) => text.replace(/(\d) (?=(?:m|h|AM|PM|June|December)\b)/g, "$1\u00a0");

function textOf(
  value: Value | null,
  { unit, price, floors }: { unit: Settings["unit"]; price: (amount: number) => string; floors: number | null },
): string | null {
  if (!value) return null;
  switch (value.kind) {
    case "area":
      return formatArea(value.squareMetres, unit);
    case "size":
      return [value, ...(value.parts ?? [])]
        .map(({ width, depth }) => (unit === "ft"
          ? `${length(width, "imperial")} × ${length(depth, "imperial")}`
          : `${width.toFixed(2)} × ${length(depth, "metric")}`))
        .join(" + ");
    case "price":
      return price(value.amount);
    case "sun":
      return value.sun.minutes
        ? `${say("sun.hourCount", { hours: (value.sun.minutes / 60).toFixed(1) })}, ${sunSpans(value.sun)}`
        : say("sun.none");
    case "airflow":
      return say(`air.${value.score}`);
    case "direction":
      return sentence(directionName(value.direction));
    case "floor":
      return value.floor === 0 ? t.floorName(0) : t.floorOf(value.floor, value.floors === undefined ? floors : value.floors);
    case "text":
      return value.text;
    case "noRoom":
      return t.noRoom;
  }
}

/**
 * Prices in the currency that the person selected. The choice stays in this browser, with the
 * other settings. A price stays in the currency of the building until its rate is here.
 */
function usePrices(base: string, hasPrices: boolean) {
  const { currency: chosen } = useSettings();
  const currency = (hasPrices && chosen) || base;
  const currencies = useCurrencies();
  const [rates, setRates] = useState<Saved<Rates> | null>(null);
  const [failed, setFailed] = useState("");
  const other = currency !== base;
  const loading = other && !rates && !failed;

  useEffect(() => {
    if (!loading) return;
    let here = true;
    getRates(base).then(
      (answer) => here && setRates(answer),
      (cause) => here && setFailed(errorText(cause)),
    );
    return () => {
      here = false;
    };
  }, [loading, base]);

  const rate = other ? rates?.data.rates[currency] : undefined;
  return {
    currency,
    options: currencies.some(([code]) => code === base) ? currencies : [[base, ""], ...currencies],
    choose: (code: string) => {
      setFailed("");
      saveSettings({ currency: code === base ? "" : code }).catch((cause) => setFailed(errorText(cause)));
    },
    show: (amount: number) => (rate ? money(amount * rate, currency) : money(amount, base)),
    loading,
    error: other ? failed || (rates && !rate ? t.noRate(currency) : "") : "",
    retry: () => {
      setFailed("");
      setRates(null);
    },
    converted: rate ? rates : null,
  };
}
