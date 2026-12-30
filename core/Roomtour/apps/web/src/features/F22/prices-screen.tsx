"use client";

import { CreditCard } from "lucide-react";
import { IconHeading } from "@/components/icon-heading";
import { useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  ApiError,
  changePrice,
  changeCreditRate,
  getPriceChanges,
  getPrices,
  getCreditRates,
  getRateChanges,
  type AdminItem,
  type AdminRate,
  type PriceChange,
  type Prices,
  type RateChange,
  type CreditRates,
  type RateValues,
} from "@/api";
import { cn } from "@/lib/utils";
import { t } from "@/messages";
import { useListParams } from "@/hooks/use-list-params";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { toast } from "@/components/ui/toast";
import { ErrorText, Waiting } from "../auth/parts";
import { errorText, useMe } from "../auth/session";
import { differences, PAYERS, showValue, VALUES } from "./billing";
import { ChangeHistory, type PastChange } from "./change-history";
import { creditsText, EditValues, Heading } from "./edit-values";

const PLAN_DAYS = 30;
// The API has the same limits.
const MOST = { price: 5_000_00, credits: 1_000_000, rate: 10_000 };

const TABS = ["plans", "credits"] as const;
type Tab = (typeof TABS)[number];
/** The edits on one page: so many that the history is about as high as the values next to it. */
const HISTORY_SIZE = { plans: 4, credits: 7 };
/** The values and their history: next to each other on a wide screen, below each other on a small one. */
const COLUMNS = "grid items-start gap-5 xl:grid-cols-5";

/** `conflict`: another admin was faster, so the form starts again with the new values. */
type Editing = ({ kind: "item"; item: AdminItem } | { kind: "rate"; rate: AdminRate }) & { conflict?: string };

/** The message, if another admin changed the values. Every other problem goes on to the form. */
function conflictText(cause: unknown): string {
  if (cause instanceof ApiError && cause.status === 409) return cause.message;
  throw cause;
}

/** The Room Tour 3D admin sets the prices and the credits of each action. The API refuses every other role too. */
export function PricesScreen() {
  const { me, error: signInError, reload } = useMe();
  const isAdmin = me?.role === "platform_admin";
  // The selected side and the page of its history are in the address.
  const tab: Tab = useSearchParams().get("status") === "credits" ? "credits" : "plans";
  const list = useListParams({ status: "plans", sizes: [HISTORY_SIZE[tab]] });
  const [prices, setPrices] = useState<Prices | null>(null);
  const [rates, setRates] = useState<CreditRates | null>(null);
  const [error, setError] = useState("");
  const [saves, setSaves] = useState(0);
  const [editing, setEditing] = useState<Editing | null>(null);
  // The form stays open while it saves, or the answer would close the next form.
  const saving = useRef(false);
  const whileSaving = async (save: () => Promise<void>) => {
    saving.current = true;
    await save().finally(() => (saving.current = false));
  };

  const load = useCallback(() => {
    Promise.all([getPrices(), getCreditRates()]).then(
      ([newPrices, newRates]) => {
        setPrices(newPrices);
        setRates(newRates);
        setError("");
      },
      (cause) => setError(errorText(cause)),
    );
  }, []);

  useEffect(() => {
    if (isAdmin) load();
  }, [isAdmin, load]);

  if (!me || !isAdmin) return <Waiting error={signInError} retry={reload} />;

  /** The new edit is the first one of the history. */
  function done(name: string) {
    toast.add({ type: "success", title: t("prices.saved", { name }) });
    setEditing(null);
    setSaves((count) => count + 1);
    list.toPage(1);
  }

  const priceRows = (kind: AdminItem["kind"]) =>
    prices?.items
      .filter((item) => item.kind === kind)
      .map((item) => ({
        key: item.id,
        name: item.name,
        values: [showValue(item, "price"), showValue(item, "credits")],
        short: [showValue(item, "price"), creditsText(item.credits)],
        change: () => setEditing({ kind: "item", item }),
      })) ?? [];

  return (
    <div className="mx-auto w-full max-w-content shrink-0 px-6 pt-2 pb-10">
      <IconHeading icon={CreditCard} title={t("prices.title")} text={t("prices.text")} />

      <Tabs value={tab} onValueChange={(value) => list.set({ status: value as Tab })} className="gap-6 pt-6">
        <TabsList className="relative w-full rounded-full border border-border bg-surface-1 p-1 group-data-horizontal/tabs:h-12 sm:w-80">
          {/* The white pill. It slides to the selected side. */}
          <span
            aria-hidden
            className={cn(
              "absolute inset-y-1 left-1 w-[calc(50%-0.25rem)] rounded-full bg-primary transition-transform duration-(--duration-slow) ease-(--ease-emphasized)",
              tab === "credits" && "translate-x-full",
            )}
          />
          {TABS.map((value) => (
            <TabsTrigger
              key={value}
              value={value}
              className="h-full rounded-full transition-colors duration-(--duration-fast) group-data-[variant=default]/tabs-list:data-active:shadow-none data-active:bg-transparent data-active:text-primary-foreground data-active:hover:text-primary-foreground dark:data-active:border-transparent dark:data-active:bg-transparent dark:data-active:text-primary-foreground dark:data-active:hover:text-primary-foreground"
            >
              {t(`prices.tab.${value}`)}
            </TabsTrigger>
          ))}
        </TabsList>

        {error && (
          <div className="space-y-3">
            <ErrorText text={error} />
            <Button variant="outline" className="h-control rounded-full px-5" onClick={load}>
              {t("prices.retry")}
            </Button>
          </div>
        )}
        {!error && !(prices && rates) && (
          <div role="status" aria-label={t("prices.loading")} className={COLUMNS}>
            <Skeleton className="h-120 rounded-2xl xl:col-span-3" />
            <Skeleton className="h-120 rounded-2xl xl:col-span-2" />
          </div>
        )}

        {/* Only the selected side is here, with its own key: the other one must not load the new page number. */}
        {prices && rates && tab === "plans" && (
          <TabsContent key="plans" value="plans" className={cn(COLUMNS, "animate-[var(--animate-rise)]")}>
            <div className="panel space-y-8 p-6 xl:col-span-3">
              <Values
                id="plans"
                title={t("prices.plans")}
                text={t("prices.plans.text", { days: PLAN_DAYS })}
                heads={[t("prices.head.plan"), t("prices.price"), t("prices.credits")]}
                rows={priceRows("plan")}
              />
              <Values
                id="packs"
                title={t("prices.packs")}
                text={t("prices.packs.text")}
                heads={[t("prices.head.pack"), t("prices.price"), t("prices.credits")]}
                rows={priceRows("pack")}
              />
            </div>
            <div className="xl:col-span-2">
              <ChangeHistory
                title={t("prices.history")}
                emptyText={t("prices.history.emptyText")}
                list={list}
                saves={saves}
                load={getPriceChanges}
                show={showPriceChange}
              />
            </div>
          </TabsContent>
        )}
        {prices && rates && tab === "credits" && (
          <TabsContent key="credits" value="credits" className={cn(COLUMNS, "animate-[var(--animate-rise)]")}>
            <div className="panel p-6 xl:col-span-3">
              <Values
                id="rates"
                title={t("rates.title")}
                text={t("rates.text")}
                heads={[t("rates.head.action"), t("rates.individual"), t("rates.enterprise")]}
                rows={rates.rates.map((rate) => ({
                  key: rate.action,
                  name: rate.name,
                  note: rate.in_use ? undefined : t("rates.notInUse"),
                  values: PAYERS.map((payer) => rateText(rate.credits[payer])),
                  short: PAYERS.map((payer) => `${t(`rates.${payer}`)}: ${rateText(rate.credits[payer])}`),
                  change: () => setEditing({ kind: "rate", rate }),
                }))}
              />
            </div>
            <div className="xl:col-span-2">
              <ChangeHistory
                title={t("rates.history")}
                emptyText={t("rates.history.emptyText")}
                list={list}
                saves={saves}
                load={getRateChanges}
                show={showRateChange}
              />
            </div>
          </TabsContent>
        )}
      </Tabs>

      <Dialog open={editing !== null} onOpenChange={(open) => !open && !saving.current && setEditing(null)}>
        <DialogContent>
          {editing?.kind === "item" && (
            <EditValues
              key={`${editing.item.id} ${editing.conflict ? JSON.stringify(editing.item) : ""}`}
              title={editing.item.name}
              conflict={editing.conflict}
              confirmText={t("prices.confirm.text")}
              fields={VALUES.map((name) => ({
                name,
                label: t(`prices.${name}`),
                value: editing.item[name],
                min: name === "price" ? editing.item.lowest : 1,
                max: MOST[name],
                scale: name === "price" ? 100 : 1,
                show: (value) => showValue({ ...editing.item, [name]: value }, name),
              }))}
              save={(values) => whileSaving(async () => {
                try {
                  setPrices(await changePrice(editing.item, values));
                  done(editing.item.name);
                } catch (cause) {
                  const conflict = conflictText(cause);
                  const fresh = await getPrices();
                  setPrices(fresh);
                  const item = fresh.items.find(({ id }) => id === editing.item.id)!;
                  setEditing({ kind: "item", item, conflict });
                }
              })}
            />
          )}
          {editing?.kind === "rate" && (
            <EditValues
              key={`${editing.rate.action} ${editing.conflict ? JSON.stringify(editing.rate) : ""}`}
              title={editing.rate.name}
              conflict={editing.conflict}
              confirmText={t("rates.confirm.text")}
              fields={PAYERS.flatMap((name) => {
                const value = editing.rate.credits[name];
                if (value === undefined) return [];
                return [{ name, label: t(`rates.${name}`), value, min: 0, max: MOST.rate, show: creditsText }];
              })}
              save={(values: RateValues) => whileSaving(async () => {
                // Only what changed. So another admin's change of the other payer stays.
                const names = differences(editing.rate.credits, values);
                const wanted: RateValues = Object.fromEntries(names.map((name) => [name, values[name]]));
                try {
                  setRates(await changeCreditRate(editing.rate.action, editing.rate.credits, wanted));
                  done(editing.rate.name);
                } catch (cause) {
                  const conflict = conflictText(cause);
                  const fresh = await getCreditRates();
                  setRates(fresh);
                  const rate = fresh.rates.find(({ action }) => action === editing.rate.action)!;
                  setEditing({ kind: "rate", rate, conflict });
                }
              })}
            />
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

type ValueRow = {
  key: string;
  name: string;
  note?: string;
  values: string[];
  /** The same values for a phone, where they are below the name. */
  short: string[];
  change: () => void;
};

function Values({ id, title, text, heads, rows }: { id: string; title: string; text: string; heads: string[]; rows: ValueRow[] }) {
  const [nameHead, ...valueHeads] = heads;
  return (
    <section aria-labelledby={id} className="space-y-2">
      <Heading id={id} title={title} text={text} />
      <Table>
        <TableHeader>
          <TableRow className="hover:bg-transparent max-sm:sr-only">
            <TableHead className="h-9 pl-0 text-xs font-normal text-muted-foreground">{nameHead}</TableHead>
            {valueHeads.map((head) => (
              <TableHead key={head} className="h-9 w-24 text-right text-xs font-normal text-muted-foreground max-sm:hidden">
                {head}
              </TableHead>
            ))}
            <TableHead className="h-9"><span className="sr-only">{t("prices.change")}</span></TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map(({ key, name, note, values, short, change }) => (
            <TableRow key={key} className="hover:bg-transparent">
              <TableCell className="py-1.5 pl-0 whitespace-normal max-sm:py-3">
                {name}
                {note && <span className="block text-muted-foreground">{note}</span>}
                <span className="flex flex-wrap gap-x-4 text-muted-foreground tabular-nums sm:hidden">
                  {short.map((value) => <span key={value} className="whitespace-nowrap">{value}</span>)}
                </span>
              </TableCell>
              {values.map((value, column) => (
                <TableCell key={valueHeads[column]} className="py-1.5 text-right tabular-nums max-sm:hidden">
                  {value}
                </TableCell>
              ))}
              <TableCell className="w-px py-1.5 pr-0 pl-4 text-right">
                <Button
                  variant="secondary"
                  className="h-control rounded-full px-4"
                  aria-label={t("prices.changeLabel", { name })}
                  onClick={change}
                >
                  {t("prices.change")}
                </Button>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </section>
  );
}

const rateText = (credits: number | undefined) =>
  credits === undefined ? t("rates.unavailable") : credits === 0 ? t("billing.rates.free") : credits.toLocaleString("en-US");

const showPriceChange = ({ old, new: next, ...change }: PriceChange): PastChange => ({
  ...change,
  values: VALUES.filter((name) => old[name] !== next[name]).map((name) =>
    name === "price"
      ? { old: showValue(old, name), next: showValue(next, name) }
      : { old: creditsText(old.credits), next: creditsText(next.credits) },
  ),
});

const showRateChange = ({ old, new: next, payer, ...change }: RateChange): PastChange => ({
  ...change,
  values: [{ label: `${t(`rates.${payer}`)}:`, old: creditsText(old), next: creditsText(next) }],
});
