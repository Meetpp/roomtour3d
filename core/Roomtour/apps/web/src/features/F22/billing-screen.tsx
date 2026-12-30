"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { useRouter } from "next/navigation";
import { firstPage } from "@/components/shell/role-menu";
import {
  Box, Check, CircleAlert, CircleCheck, ClipboardCheck, Coins, CreditCard, FlaskConical, Gem, Image as ImageIcon, Info,
  Minus, Plus, Printer, Receipt, ScanLine, Sparkles, TriangleAlert, Video,
} from "lucide-react";
import {
  ApiError,
  checkPayments,
  createPaymentOrder,
  getBilling,
  verifyPayment,
  type Billing,
  type BillingItem,
  type BillingPayment,
  type Currency,
  type Me,
} from "@/api";
import { cn } from "@/lib/utils";
import { t } from "@/messages";
import { SearchChoice } from "@/components/choice";
import { IconDot, IconHeading } from "@/components/icon-heading";
import { notify } from "@/components/notify";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { loadSettings, saveSettings, useCurrencies, useSettingsState } from "../architect-panel/settings";
import { ErrorText, Panel, Waiting } from "../auth/parts";
import { errorText, rememberPlanOffer, signInPath, useMe } from "../auth/session";
import { canPay, currencyName, day, isDollars, money, typedMonths } from "./billing";
import { openCheckout } from "./checkout";
import { creditsText, Heading, monthsText } from "./edit-values";
import { Invoice } from "./invoice";
import { forgetUnconfirmed, keepUnconfirmed, readUnconfirmed, watchUnconfirmed, type Unconfirmed } from "./unconfirmed";

/** The wait before we ask about a payment again. It doubles each time. */
const FIRST_WAIT_MS = 2_000;
const LONGEST_WAIT_MS = 60_000;

/** Asks now, and again after each wait, until the answer is `true`. Returns the function that stops it. */
function askAgain(ask: (stopped: () => boolean, wait: number) => Promise<boolean>) {
  let stopped = false;
  let timer: number | undefined;
  async function run(wait: number) {
    const finished = await ask(() => stopped, wait);
    if (!finished && !stopped) timer = window.setTimeout(run, wait, Math.min(wait * 2, LONGEST_WAIT_MS));
  }
  void run(FIRST_WAIT_MS);
  return () => {
    stopped = true;
    window.clearTimeout(timer);
  };
}

function doneText(kind: BillingItem["kind"] | undefined, name: string, endsAt: string | null) {
  return kind === "plan" && endsAt
    ? t("billing.done.plan", { name, date: day(endsAt) })
    : t("billing.done.pack", { name });
}

/** What Razorpay told the server about a payment that this page did not know yet. */
const newPayment = (known: BillingPayment[] | null, { payments, plan }: Billing) => {
  const found = payments.find(({ id }) => !known?.some((payment) => payment.id === id));
  return found && doneText(found.invoice?.kind, found.name, plan.ends_at);
};

const notStarted = (reason: string): Notice => ({
  kind: "notStarted",
  title: t("billing.notStarted.title"),
  text: `${reason} ${t("billing.failed.same")}`,
});

type Notice =
  | { kind: "done"; text: string }
  | { kind: "failed"; reason: string }
  // The payment window did not open, so this is not about money.
  | { kind: "notStarted"; title: string; text: string }
  // No result: a person can pay in the app of a bank, and close the window before Razorpay knows it.
  | { kind: "closed" }
  // The page said that it checks the last payment, and no money came.
  | { kind: "gone" }
  | { kind: "confirming"; payment: Unconfirmed };

export function BillingScreen() {
  const { me, error, reload } = useMe();
  if (!me) return <Waiting error={error} retry={reload} />;
  if (!canPay(me)) {
    const waits = me.organization !== null && me.organization.status !== "approved";
    return (
      <Panel
        title={t("billing.title")}
        description={t(waits ? "billing.notApproved" : "billing.notAllowed")}
      />
    );
  }
  return <BillingPage key={me.id} me={me} />;
}

/** The step after the approval of a business: the owner buys the plan now, or starts with the free credits. */
export function PlanOfferScreen() {
  const router = useRouter();
  const { me, error, reload } = useMe();
  const offered = me?.role === "owner" && me.organization?.status === "approved";

  useEffect(() => {
    if (!me) return;
    if (offered) rememberPlanOffer(me.organization!.id);
    else router.replace(firstPage(me.role));
  }, [me, offered, router]);

  if (!me || !offered) return <Waiting error={error} retry={reload} />;
  return <BillingPage key={me.id} me={me} offer />;
}

/** `offer`: the short page after the approval, with the plan only and a way to skip it. */
function BillingPage({ me, offer = false }: { me: Me; offer?: boolean }) {
  const router = useRouter();
  const [billing, setBilling] = useState<Billing | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice | null>(() => {
    const payment = readUnconfirmed(me.id);
    return payment && { kind: "confirming", payment };
  });

  // The payments on the page. Null: the first answer is not here yet.
  const known = useRef<BillingPayment[] | null>(null);
  useEffect(() => {
    if (billing) known.current = billing.payments;
  }, [billing]);

  const load = useCallback(() => {
    getBilling().then(
      (answer) => {
        const text = known.current && newPayment(known.current, answer);
        if (text) setNotice({ kind: "done", text });
        setBilling(answer);
        setError("");
      },
      (cause) => setError(errorText(cause)),
    );
  }, []);

  useEffect(load, [load]);

  // Somebody can use credits or pay in another tab, or in the app of a bank. Not in the middle of a payment here.
  const inPayment = busy !== null || notice?.kind === "confirming";
  useEffect(() => {
    if (inPayment) return;
    const again = () => document.visibilityState === "visible" && load();
    document.addEventListener("visibilitychange", again);
    return () => document.removeEventListener("visibilitychange", again);
  }, [inPayment, load]);

  // Another tab may finish checkout while this page is already open.
  useEffect(() => {
    if (busy || notice?.kind === "confirming") return;
    return watchUnconfirmed(me.id, (payment) => setNotice({ kind: "confirming", payment }));
  }, [me.id, busy, notice?.kind]);

  // Next.js keeps this page while another one is open. An old message is wrong when the person comes back.
  // An invoice that stays would print in the place of the other page.
  const [printed, setPrinted] = useState<BillingPayment | null>(null);
  const closeInvoice = useCallback(() => setPrinted(null), []);
  useLayoutEffect(
    () => () => {
      setNotice((old) => (old?.kind === "confirming" ? old : null));
      closeInvoice();
    },
    [closeInvoice],
  );

  function printInvoice(payment: BillingPayment) {
    // The sheet must be on the page before the print window reads it.
    flushSync(() => setPrinted(payment));
    window.print();
  }

  // The buttons for the credit packs are far below the message, most of all on a phone.
  const message = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (notice) message.current?.scrollIntoView({ block: "center" });
  }, [notice]);

  // Razorpay has the money, so a problem of our server or of the webhook is not a problem of the person.
  // It goes to the console, and we ask again until the payment is confirmed.
  const unconfirmed = notice?.kind === "confirming" ? notice.payment : null;
  const loaded = billing !== null;
  useEffect(() => {
    if (!unconfirmed || !loaded) return;
    const { result, item } = unconfirmed;
    return askAgain(async (stopped, wait) => {
      try {
        const changed = await verifyPayment(result);
        if (stopped()) return true;
        forgetUnconfirmed(me.id, result.order_id);
        setBilling(changed);
        // Not in this list: the person paid before they joined or left a business.
        const isHere = changed.payments.some(({ invoice }) => !invoice || invoice.reference === result.payment_id);
        const text = isHere ? doneText(item.kind, item.name, changed.plan.ends_at) : t("billing.done.elsewhere");
        setNotice({ kind: "done", text });
        return true;
      } catch (cause) {
        if (stopped()) return true;
        if (cause instanceof ApiError && cause.status === 402) {
          forgetUnconfirmed(me.id, result.order_id);
          setNotice({ kind: "failed", reason: cause.message });
          return true;
        }
        if (cause instanceof ApiError && cause.status === 404) {
          // To ask again never helps, and it would lock the page for a day. The server still asks Razorpay.
          console.error(`The server does not know payment ${result.payment_id}.`, cause);
          forgetUnconfirmed(me.id, result.order_id);
          setNotice(null);
          load();
          return true;
        }
        console.error(`Payment ${result.payment_id} is not confirmed yet. The next try is in ${wait / 1000} s.`, cause);
        if (!(cause instanceof ApiError && cause.status === 401)) return false;
        router.replace(signInPath());
        return true;
      }
    });
  }, [unconfirmed, loaded, me.id, router, load]);

  // The page knows nothing of a payment that ran when it was closed or loaded again. The server asks Razorpay.
  const lastPayment = billing?.last_payment ?? "settled";
  const checking = lastPayment !== "settled" && busy === null && unconfirmed === null;
  useEffect(() => {
    if (!checking) return;
    // Then the person reads "We are checking your last payment", so they also need the result.
    let told = false;
    return askAgain(async (stopped, wait) => {
      try {
        const changed = await checkPayments();
        if (stopped()) return true;
        const text = newPayment(known.current, changed);
        const waits = changed.last_payment === "waiting";
        setBilling(changed);
        if (text) setNotice({ kind: "done", text });
        else if (told && !waits) setNotice({ kind: "gone" });
        told ||= waits;
        return !waits;
      } catch (cause) {
        if (stopped()) return true;
        console.error(`The last payment is not checked yet. The next try is in ${wait / 1000} s.`, cause);
        if (cause instanceof ApiError && cause.status === 401) {
          router.replace(signInPath());
          return true;
        }
        told = true;
        setBilling((old) => old && { ...old, last_payment: "waiting" });
        return false;
      }
    });
  }, [checking, router]);

  async function pay(item: BillingItem, currency: Currency, months?: number) {
    // The storage event from the other tab may still be queued.
    const pending = readUnconfirmed(me.id);
    if (pending) return setNotice({ kind: "confirming", payment: pending });
    setBusy(item.id);
    setNotice(null);
    let started = false;
    try {
      // A payment can run in another tab, or on the device of another admin. Two would charge two times.
      const now = await checkPayments();
      const text = newPayment(known.current, now);
      if (text || now.last_payment === "waiting") {
        setBilling(now);
        if (text) setNotice({ kind: "done", text });
        return setBusy(null);
      }
      const order = await createPaymentOrder(item, currency, months);
      const outcome = await openCheckout(order, me).catch(() => null);
      started = outcome !== null && !outcome.result;
      if (outcome?.result) {
        const payment = { result: outcome.result, item };
        keepUnconfirmed(me.id, payment);
        setNotice({ kind: "confirming", payment });
      } else if (!outcome) setNotice(notStarted(t("billing.notStarted.script")));
      else if (!outcome.reason) setNotice({ kind: "closed" });
      else {
        // The texts of Razorpay end with or without a full stop.
        const reason = outcome.reason.trim().replace(/\.$/, "");
        setNotice({ kind: "failed", reason: t("billing.failed.reason", { reason }) });
      }
    } catch (cause) {
      const status = cause instanceof ApiError ? cause.status : 0;
      if (status === 401) router.replace(signInPath());
      else if (status === 409) {
        // The price or the exchange rate changed: show the new price.
        setNotice({ kind: "notStarted", title: t("billing.notStarted.price"), text: errorText(cause) });
        load();
      } else setNotice(notStarted(errorText(cause)));
    }
    // The window closed with no payment, or before Razorpay told us about one. Only Razorpay knows.
    if (started) setBilling((old) => old && { ...old, last_payment: old.last_payment && "unknown" });
    setBusy(null);
  }

  // Always fresh: the tab can still have the choice of the last person who was signed in.
  useEffect(() => loadSettings(true), []);
  const { settings, source } = useSettingsState();
  const [changing, setChanging] = useState(false);
  const [currencyError, setCurrencyError] = useState("");
  /** Empty: automatic. */
  async function changeCurrency(currency: string) {
    setChanging(true);
    setCurrencyError("");
    try {
      await saveSettings({ currency });
      setBilling(await getBilling());
      notify.success(t("billing.currency.saved"));
    } catch (cause) {
      const reason = cause instanceof Error ? cause.message : errorText(cause);
      setCurrencyError(t("billing.currency.failed", { reason }));
    }
    setChanging(false);
  }

  const plan = billing?.items.find((item) => item.kind === "plan");
  const free = billing?.rates.filter(({ credits }) => credits === 0) ?? [];
  // While a payment is not confirmed, a second one could charge the person two times.
  const locked = busy !== null || changing || unconfirmed !== null || checking || !billing?.ready;

  // Nothing to offer to a business that already has the plan. After a payment here, its message stays.
  const hasPlan = offer && billing?.plan.state === "active" && !notice;
  useEffect(() => {
    if (hasPlan) router.replace(firstPage(me.role));
  }, [hasPlan, me.role, router]);

  const loadFailed = error && !billing && (
    <Alert variant="destructive">
      <AlertDescription className="space-y-3">
        <p>{error}</p>
        <Button variant="outline" className="h-control rounded-full px-5" onClick={load}>
          {t("billing.retry")}
        </Button>
      </AlertDescription>
    </Alert>
  );

  const messages = billing && (
    <>
      <Message
        icon={billing.ready ? <FlaskConical /> : <TriangleAlert className="text-warning" />}
        title={t(billing.ready ? "billing.test.title" : "billing.notReady.title")}
        text={t(billing.ready ? "billing.test.text" : "billing.notReady.text")}
      />

      {/* Always there, so a screen reader hears the message when it appears. */}
      <div ref={message} aria-live="polite" className="empty:absolute">
        {notice?.kind === "done" && (
          <Message
            icon={<CircleCheck className="text-success" />}
            title={t("billing.done.title")}
            text={notice.text}
          />
        )}
        {notice?.kind === "failed" && (
          <Message
            icon={<CircleAlert className="text-destructive" />}
            title={t("billing.failed.title")}
            text={`${notice.reason} ${t("billing.failed.same")}`}
          />
        )}
        {notice?.kind === "notStarted" && (
          <Message icon={<TriangleAlert className="text-warning" />} title={notice.title} text={notice.text} />
        )}
        {notice?.kind === "closed" && lastPayment !== "waiting" && (
          <Message icon={<Info />} title={t("billing.closed.title")} text={t("billing.closed.text")} />
        )}
        {notice?.kind === "gone" && (
          <Message icon={<Info />} title={t("billing.gone.title")} text={t("billing.gone.text")} />
        )}
        {notice?.kind === "confirming" && (
          <Message
            icon={<Spinner />}
            title={t("billing.confirming.title")}
            text={t("billing.confirming.text")}
          />
        )}
        {/* Not in the first second: most of the time the answer is that nobody paid. */}
        {checking && lastPayment === "waiting" && (
          <Message icon={<Spinner />} title={t("billing.checking.title")} text={t("billing.checking.text")} />
        )}
      </div>
    </>
  );

  const planCard = billing && plan && (
    <PlanCard
      // After a payment the months start at 1 again, so a second click does not buy them all again.
      key={billing.plan.ends_at}
      billing={billing}
      plan={plan}
      isBusiness={me.organization !== null}
      busy={busy === plan.id}
      locked={locked}
      onPay={(months) => pay(plan, billing.currency, months)}
      currency={
        <CurrencyChoice
          chosen={source === "account" ? settings.currency : ""}
          shown={billing.currency}
          // Another choice in the middle of a payment would change the price under it.
          disabled={source !== "account" || busy !== null || changing || unconfirmed !== null || checking}
          error={currencyError}
          onChange={changeCurrency}
        />
      }
    />
  );

  if (offer) {
    const paid = notice?.kind === "done";
    const start = () => router.replace(firstPage(me.role));
    return (
      <div className="mx-auto w-full max-w-3xl shrink-0 space-y-6 px-4 pt-2 pb-10 sm:px-6">
        <header className="space-y-2 text-center">
          <h1 className="text-3xl font-medium tracking-tight">{t("choosePlan.title")}</h1>
          <p className="break-words text-muted-foreground">
            {t("choosePlan.text", { name: me.organization?.name ?? "" })}
          </p>
        </header>
        {loadFailed}
        {!billing && !error && (
          <Skeleton role="status" aria-label={t("billing.loading")} className="h-96 rounded-2xl" />
        )}
        {messages}
        {paid ? (
          <div className="flex justify-center">
            <Button className="h-control rounded-full px-5" onClick={start}>
              {t("choosePlan.continue")}
            </Button>
          </div>
        ) : (
          <>
            {planCard}
            <div className="panel flex flex-wrap items-center gap-4 p-6">
              <div className="min-w-0 flex-1 basis-64 space-y-1">
                {billing && (
                  <p className="font-medium">
                    {t("choosePlan.free", { credits: billing.credits.total.toLocaleString("en-US") })}
                  </p>
                )}
                <p className="text-sm text-muted-foreground">{t("choosePlan.limit")}</p>
              </div>
              <Button variant="outline" className="h-control rounded-full px-5 max-sm:w-full" onClick={start}>
                {t("choosePlan.skip")}
              </Button>
            </div>
          </>
        )}
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-content shrink-0 space-y-6 px-6 pt-2 pb-10">
      <IconHeading
        icon={CreditCard}
        title={t("billing.title")}
        text={t("billing.text", { name: me.organization?.name ?? t("billing.yourself") })}
      />

      {loadFailed}

      {!billing && !error && (
        <div role="status" aria-label={t("billing.loading")} className="grid gap-4 lg:grid-cols-3">
          <Skeleton className="h-80 rounded-2xl lg:col-span-2" />
          <Skeleton className="h-80 rounded-2xl" />
        </div>
      )}

      {billing && plan && (
        <>
          {messages}

          <div className="grid gap-4 lg:grid-cols-3">
            {planCard}
            <CreditsCard credits={billing.credits} />
          </div>

          <section aria-labelledby="packs" className="space-y-4">
            <Heading id="packs" title={t("billing.packs")} text={t("billing.packs.text")} />
            <ul className="grid gap-4 sm:grid-cols-3">
              {billing.items
                .filter((item) => item.kind === "pack")
                .map((item, index) => {
                  const price = money(item.price, billing.currency);
                  return (
                    <li key={item.id} className="panel flex flex-col gap-4 p-6">
                      <div className="space-y-1">
                        <CoinStack count={index + 1} />
                        <p className="text-xl font-medium tabular-nums">{item.name}</p>
                        {/* Not in the button: a price can be long, for example LAK 1,194,552.20. In a narrow
                            card the line breaks after LAK, never inside the number. */}
                        <p className="text-base text-muted-foreground tabular-nums">{price.replace("\u00a0", " ")}</p>
                      </div>
                      <Button
                        variant="outline"
                        // The card is grey too: with the quiet fill, the button looks switched off.
                        className="mt-auto h-control w-full rounded-full border-foreground bg-transparent px-5 hover:bg-foreground hover:text-background dark:border-foreground dark:bg-transparent dark:hover:bg-foreground"
                        aria-label={t("billing.packs.buyLabel", { name: item.name, price })}
                        disabled={locked}
                        onClick={() => pay(item, billing.currency)}
                      >
                        {busy === item.id && <Spinner />}
                        {t(busy === item.id ? "billing.working" : "billing.packs.buy")}
                      </Button>
                    </li>
                  );
                })}
            </ul>
          </section>

          <div className="grid items-start gap-6 lg:grid-cols-2">
            <section aria-labelledby="rates" className="space-y-4">
              <Heading id="rates" title={t("billing.rates")} text={t("billing.rates.text")} />
              <div className="panel px-6 pb-5">
                <dl className="divide-y divide-border text-sm">
                  {billing.rates.filter(({ credits }) => credits > 0).map(({ action, name, credits }) => (
                    <div key={action} className="flex items-center gap-4 py-3">
                      <IconDot icon={RATE_ICON[action] ?? Sparkles} />
                      <dt className="min-w-0 flex-1 break-words">{name}</dt>
                      <dd className="shrink-0 font-medium tabular-nums">{creditsText(credits)}</dd>
                    </div>
                  ))}
                </dl>
                {free.length > 0 && (
                  <div className="space-y-3 border-t border-border pt-4">
                    <p className="text-sm font-medium">{t("billing.rates.free")}</p>
                    <ul className="flex flex-wrap gap-2">
                      {free.map(({ action, name }) => (
                        <li key={action} className="flex items-center gap-2 rounded-full bg-surface-2 px-3 py-1.5 text-sm">
                          <Check aria-hidden className="size-4 text-accent" />
                          {name}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            </section>

            <section aria-labelledby="payments" className="space-y-4">
              <Heading id="payments" title={t("billing.payments")} text={t("billing.payments.text")} />
              {billing.payments.length === 0 ? (
                <Empty className="panel py-10">
                  <EmptyHeader>
                    <EmptyMedia variant="icon"><Receipt /></EmptyMedia>
                    <EmptyTitle>{t("billing.payments.empty")}</EmptyTitle>
                    <EmptyDescription>{t("billing.payments.emptyText")}</EmptyDescription>
                  </EmptyHeader>
                </Empty>
              ) : (
                <dl className="panel divide-y divide-border px-6 text-sm">
                  {billing.payments.map((payment) => (
                    <Line
                      key={payment.id}
                      name={[
                        payment.name,
                        (payment.invoice?.months ?? 1) > 1 && monthsText(payment.invoice!.months!),
                        day(payment.paid_at),
                      ].filter(Boolean).join(" · ")}
                      className={payment.invoice && "items-center py-2"}
                    >
                      {money(payment.amount, payment.currency)}
                      {payment.invoice && (
                        <Button
                          variant="ghost"
                          className="-mr-3 ml-1 h-control rounded-full px-3"
                          aria-label={t("billing.payments.invoiceLabel", {
                            name: payment.name,
                            date: day(payment.paid_at),
                          })}
                          onClick={() => printInvoice(payment)}
                        >
                          <Printer />
                          {t("billing.payments.invoice")}
                        </Button>
                      )}
                    </Line>
                  ))}
                </dl>
              )}
            </section>
          </div>

          {printed?.invoice && (
            <Invoice
              payment={printed}
              invoice={printed.invoice}
              business={me.organization?.name}
              days={billing.plan_days}
              onPrinted={closeInvoice}
            />
          )}
        </>
      )}
    </div>
  );
}

const RATE_ICON: Record<string, typeof Box> = {
  read_plan: ScanLine,
  create_3d: Box,
  clip: Video,
  room_images: ImageIcon,
  booking_record: ClipboardCheck,
};

/** More coins for a larger pack. The name beside it says the number. */
function CoinStack({ count }: { count: number }) {
  return (
    <span aria-hidden className="mb-3 flex -space-x-4">
      {Array.from({ length: count }, (_, index) => (
        <span key={index} className="grid size-control place-items-center rounded-full border border-border-strong bg-surface-2">
          <Coins className="size-5" />
        </span>
      ))}
    </span>
  );
}

function CurrencyChoice({
  chosen,
  shown,
  disabled,
  error,
  onChange,
}: {
  chosen: string;
  shown: Currency;
  disabled: boolean;
  error: string;
  onChange: (code: string) => void;
}) {
  const currencies = useCurrencies();
  const words = { name: currencyName(shown), code: shown.code };
  return (
    <div className="space-y-2 text-sm">
      <label htmlFor="currency" className="block font-medium">{t("billing.currency.label")}</label>
      <SearchChoice
        id="currency"
        value={chosen}
        disabled={disabled}
        aria-describedby="currency-text"
        onValue={onChange}
        options={[
          { value: "", label: t("billing.currency.auto") },
          ...currencies.map(([code, name]) => ({ value: code, label: `${code} – ${name}` })),
        ]}
      />
      <ErrorText text={error} />
      <p id="currency-text" className="text-muted-foreground">
        {chosen && chosen !== shown.code
          ? t("billing.currency.noRate", { code: chosen })
          : isDollars(shown)
            ? t("billing.currency.dollars")
            : t(chosen ? "billing.currency.chosen" : "billing.currency", words)}{" "}
        {t("billing.currency.hint")}
      </p>
    </div>
  );
}

function PlanCard({
  billing,
  plan,
  isBusiness,
  busy,
  locked,
  onPay,
  currency,
}: {
  billing: Billing;
  plan: BillingItem;
  isBusiness: boolean;
  busy: boolean;
  locked: boolean;
  onPay: (months: number) => void;
  currency: ReactNode;
}) {
  const { state, ends_at } = billing.plan;
  const most = billing.max_months ?? 1;
  const [typed, setTyped] = useState("1");
  const valid = typedMonths(typed, most);
  // While the field is wrong, the card shows one month, and nobody can pay.
  const months = valid ?? 1;
  const price = money(plan.price * months, billing.currency);
  const days = billing.plan_days * months;
  const facts = [
    t("billing.plan.gives", { credits: (plan.credits * months).toLocaleString("en-US"), days }),
    t(isBusiness ? "billing.plan.free.enterprise" : "billing.plan.free.individual"),
    t("billing.plan.once"),
  ];

  return (
    <section aria-labelledby="plan" className="panel flex flex-col gap-6 p-6 lg:col-span-2">
      <div className="space-y-1">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="plan" className="text-sm text-muted-foreground">
            {t(state === "none" ? "billing.plan.offer" : "billing.plan")}
          </h2>
          <Badge className="text-sm" variant={state === "active" ? "secondary" : "outline"}>
            <span
              aria-hidden
              className={cn(
                "size-2 rounded-full",
                { none: "bg-muted-foreground", active: "bg-success", ended: "bg-warning" }[state],
              )}
            />
            {t(`billing.plan.state.${state}`)}
          </Badge>
        </div>
        <div className="flex items-center gap-4 pt-2">
          <IconDot icon={Gem} />
          <p className="text-3xl font-medium tracking-tight">{plan.name}</p>
        </div>
        <p className="pt-2 text-base text-muted-foreground">
          {/* An active plan can have an older price, so this one is only for the next payment. */}
          {ends_at && `${t(state === "active" ? "billing.plan.endsOn" : "billing.plan.endedOn", { date: day(ends_at) })} `}
          {t(state === "active" ? "billing.plan.nextPrice" : "billing.plan.price", { price, days })}
        </p>
      </div>
      <div className="grid gap-6 border-y border-border py-5 sm:grid-cols-2">
        <ul className="space-y-3 text-sm">
          {facts.map((fact) => (
            <li key={fact} className="flex gap-2">
              <CircleCheck aria-hidden className="mt-0.5 size-4 shrink-0 text-accent" />
              {fact}
            </li>
          ))}
        </ul>
        {currency}
      </div>
      {most > 1 && (
        <div className="space-y-2 text-sm">
          <label htmlFor="months" className="block font-medium">{t("billing.months.label")}</label>
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="icon"
              className="size-control rounded-full"
              aria-label={t("billing.months.less")}
              disabled={locked || months <= 1}
              onClick={() => setTyped(String(months - 1))}
            >
              <Minus />
            </Button>
            <Input
              id="months"
              inputMode="numeric"
              autoComplete="off"
              maxLength={3}
              className="h-control w-16 rounded-full text-center tabular-nums"
              value={typed}
              disabled={locked}
              aria-invalid={valid === null}
              aria-describedby="months-text"
              onChange={(event) => setTyped(event.target.value)}
            />
            <Button
              variant="outline"
              size="icon"
              className="size-control rounded-full"
              aria-label={t("billing.months.more")}
              disabled={locked || months >= most}
              onClick={() => setTyped(String(months + 1))}
            >
              <Plus />
            </Button>
          </div>
          <div id="months-text" aria-live="polite">
            {valid === null ? (
              <ErrorText text={t("billing.months.wrong", { most })} />
            ) : (
              <p className="text-muted-foreground">
                {t("billing.months.text", { price: money(plan.price, billing.currency), days: billing.plan_days })}
              </p>
            )}
          </div>
        </div>
      )}
      <div className="mt-auto flex flex-wrap items-center gap-3">
        <Button
          className="h-control rounded-full px-5 max-sm:w-full"
          disabled={locked || valid === null}
          onClick={() => onPay(months)}
        >
          {busy && <Spinner />}
          {busy ? t("billing.working") : t(state === "active" ? "billing.plan.renew" : "billing.plan.pay", { price })}
        </Button>
        {state === "active" && (
          <p className="min-w-0 flex-1 basis-56 text-sm text-muted-foreground">{t("billing.plan.renewText", { days })}</p>
        )}
      </div>
    </section>
  );
}

function CreditsCard({ credits }: { credits: Billing["credits"] }) {
  const { level } = credits;

  return (
    <section aria-labelledby="credits" className="panel flex flex-col gap-4 p-6">
      <h2 id="credits" className="text-sm text-muted-foreground">{t("billing.credits")}</h2>
      <div className="flex items-center gap-4">
        <IconDot icon={Coins} />
        <p>
          <span className="text-4xl font-medium tracking-tight tabular-nums">{credits.total.toLocaleString("en-US")}</span>{" "}
          <span className="text-sm text-muted-foreground">{t("billing.credits.left")}</span>
        </p>
      </div>
      {/* Which part ends with the plan. The words and numbers are in the list below it. */}
      <div aria-hidden className="flex h-2 gap-0.5 overflow-hidden rounded-full bg-surface-3">
        {credits.plan > 0 && <span className="bg-accent" style={{ flexGrow: credits.plan }} />}
        {credits.extra > 0 && <span className="bg-accent-3" style={{ flexGrow: credits.extra }} />}
      </div>
      <dl className="divide-y divide-border text-sm">
        {([["plan", "bg-accent"], ["extra", "bg-accent-3"]] as const).map(([part, color]) => (
          <div key={part} className="flex items-center gap-3 py-3">
            <span aria-hidden className={cn("size-2 rounded-full", color)} />
            <dt className="flex-1 text-muted-foreground">{t(`billing.credits.${part}`)}</dt>
            <dd className="font-medium tabular-nums">{credits[part].toLocaleString("en-US")}</dd>
          </div>
        ))}
      </dl>
      {level === "ok" ? (
        <p className="text-sm text-muted-foreground">{t("billing.credits.order")}</p>
      ) : (
        <div className="space-y-1 text-sm">
          <p className="flex items-center gap-2 font-medium">
            <TriangleAlert
              aria-hidden
              className={cn("size-4 shrink-0", level === "empty" ? "text-destructive" : "text-warning")}
            />
            {t(`billing.level.${level}`)}
          </p>
          <p className="text-muted-foreground">{t("billing.level.text")}</p>
        </div>
      )}
    </section>
  );
}

function Line({ name, className, children }: { name: string; className?: string; children: ReactNode }) {
  return (
    <div className={cn("flex items-baseline justify-between gap-4 py-3", className)}>
      <dt className="min-w-0 break-words text-muted-foreground">{name}</dt>
      <dd className="flex shrink-0 items-center tabular-nums">{children}</dd>
    </div>
  );
}

function Message({ icon, title, text }: { icon: ReactNode; title: string; text: string }) {
  return (
    <div className="panel flex flex-wrap items-center gap-x-4 gap-y-3 px-6 py-4 text-sm">
      <span aria-hidden className="shrink-0 [&_svg]:size-5">{icon}</span>
      <div className="min-w-0 flex-1 basis-56">
        <p className="font-medium">{title}</p>
        <p className="break-words text-muted-foreground">{text}</p>
      </div>
    </div>
  );
}
