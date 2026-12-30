"use client";

import { useEffect, useState, type FormEvent } from "react";
import { CircleCheck, FlaskConical } from "lucide-react";
import { ApiError, startBookingPayment, verifyBookingPayment, type Booking, type PaymentResult } from "@/api";
import { notify } from "@/components/notify";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { REQUIRED } from "@/components/required";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { formatPrice } from "@/features/architect-panel/settings";
import { errorText } from "@/features/auth/session";
import { PILL } from "@/features/F19/parts";
import { openCheckout } from "@/features/F22/checkout";
import { forgetUnconfirmed, keepUnconfirmed, readUnconfirmed } from "@/features/F22/unconfirmed";
import { t } from "@/messages";
import { momentText } from "./record";

type Props = {
  booking: Booking;
  onChange: (booking: Booking) => void;
};

/** The test payment under a locked record. The record itself never changes. */
export function BookingPayment({ booking, onChange }: Props) {
  const { payment } = booking;
  return (
    <section aria-labelledby="booking-payment" className="panel space-y-4 p-6">
      <div className="flex flex-wrap items-center gap-3">
        <h2 id="booking-payment" className="text-xl">{t("bookings.payment")}</h2>
        <Badge variant="secondary"><FlaskConical aria-hidden />{t("bookings.payment.test")}</Badge>
      </div>
      <div aria-live="polite">
        {payment ? (
          <div className="flex items-start gap-3">
            <CircleCheck aria-hidden className="mt-0.5 size-5 shrink-0 text-success" />
            <div className="min-w-0">
              <p className="font-medium">{t("bookings.payment.paid", { amount: formatPrice(payment.amount, payment.currency) })}</p>
              <p className="text-sm break-words text-muted-foreground">
                {t("bookings.payment.paid.text", { time: momentText(payment.paid_at, booking.time_zone), reference: payment.reference })}
              </p>
            </div>
          </div>
        ) : booking.payments_ready ? (
          <PayForm booking={booking} onChange={onChange} />
        ) : (
          <p className="text-sm text-muted-foreground">{t("bookings.payment.notReady")}</p>
        )}
      </div>
    </section>
  );
}

function PayForm({ booking, onChange }: Props) {
  // A closed tab must not lose a payment, or the buyer could pay a second time.
  const place = `booking.${booking.id}`;
  const [waiting, setWaiting] = useState<PaymentResult | null>(() => readUnconfirmed(place)?.result ?? null);
  const [amount, setAmount] = useState("");
  const [wrong, setWrong] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");

  async function check(result: PaymentResult) {
    setBusy(true);
    setProblem("");
    try {
      const changed = await verifyBookingPayment(booking.id, result);
      forgetUnconfirmed(place, result.order_id);
      onChange(changed);
      notify.success(t("bookings.payment.done"));
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 402) {
        forgetUnconfirmed(place, result.order_id);
        setWaiting(null);
      }
      setProblem(errorText(cause));
    } finally {
      setBusy(false);
    }
  }

  // The tab was closed before the server confirmed the payment: ask again when the page opens.
  useEffect(() => {
    const saved = readUnconfirmed(place);
    if (!saved) return;
    let here = true;
    verifyBookingPayment(booking.id, saved.result).then(
      (changed) => {
        forgetUnconfirmed(place, saved.result.order_id);
        if (here) onChange(changed);
      },
      () => {}, // The button "Check again" stays.
    );
    return () => {
      here = false;
    };
    // Only when the page opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [place]);

  async function pay(event: FormEvent) {
    event.preventDefault();
    const value = Number(amount);
    if (!(value >= 1 && value <= booking.price)) return setWrong(true);
    setBusy(true);
    setProblem("");
    try {
      const order = await startBookingPayment(booking.id, value);
      const outcome = await openCheckout(order, { name: booking.buyer, email: "" }).catch(() => null);
      if (outcome?.result) {
        keepUnconfirmed(place, { result: outcome.result, item: { kind: "pack", name: order.name } });
        setWaiting(outcome.result);
        return await check(outcome.result);
      }
      setProblem(
        !outcome
          ? t("bookings.payment.script")
          : outcome.reason
            ? t("bookings.payment.failed", { reason: outcome.reason.trim().replace(/\.$/, "") })
            : t("bookings.payment.closed"),
      );
    } catch (cause) {
      setProblem(errorText(cause));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      {waiting ? (
        <div className="flex flex-wrap items-center gap-3">
          <p className="text-sm">{t("bookings.payment.checking")}</p>
          <Button variant="outline" className={PILL} disabled={busy} onClick={() => check(waiting)}>
            {busy && <Spinner />}{t("bookings.payment.check")}
          </Button>
        </div>
      ) : (
        <form noValidate onSubmit={pay} className="space-y-4">
          <p className="text-sm text-muted-foreground">{t("bookings.payment.text")}</p>
          <div className="flex flex-wrap items-end gap-3">
            <Field data-invalid={wrong} className="w-full sm:w-60">
              <FieldLabel htmlFor="booking-amount" className={REQUIRED}>{t("bookings.payment.amount", { currency: booking.currency })}</FieldLabel>
              <Input
                id="booking-amount"
                type="number"
                inputMode="decimal"
                min={1}
                max={booking.price}
                step="any"
                className="h-control"
                value={amount}
                aria-invalid={wrong}
                aria-describedby={wrong ? "booking-amount-wrong" : undefined}
                onChange={(event) => {
                  setAmount(event.target.value);
                  setWrong(false);
                }}
              />
            </Field>
            <Button type="submit" className={PILL} disabled={busy}>
              {busy && <Spinner />}{t("bookings.payment.pay")}
            </Button>
          </div>
          {wrong && <FieldError id="booking-amount-wrong">{t("bookings.payment.wrong", { price: formatPrice(booking.price, booking.currency) })}</FieldError>}
        </form>
      )}
      {problem && (
        <Alert variant="destructive"><AlertDescription>{problem}</AlertDescription></Alert>
      )}
    </div>
  );
}
