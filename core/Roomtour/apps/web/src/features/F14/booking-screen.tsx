"use client";

import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { useState, type ReactNode } from "react";
import { ArrowDown, ArrowLeft, ArrowRight, Check, HandHeart, Lock, ShieldAlert, ShieldCheck, Trash2, TriangleAlert } from "lucide-react";
import { ApiError, confirmAsBuilder, confirmAsBuyer, deleteBooking, getBooking, type Booking } from "@/api";
import { notify } from "@/components/notify";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Spinner } from "@/components/ui/spinner";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatArea, formatPrice } from "@/features/architect-panel/settings";
import { errorText } from "@/features/auth/session";
import { LoadError, Page, PILL, Rows, SampleBadge, useLoad } from "@/features/F19/parts";
import { DeleteDialog } from "@/features/projects/delete-dialog";
import { en } from "@/i18n/en";
import { cn } from "@/lib/utils";
import { t } from "@/messages";
import { boxOf, inFeet, lengthText } from "../plan-to-home/plan-home";
import { BookingPayment } from "./booking-payment";
import { BookingPlan } from "./booking-plan";
import { areaOf, isRectangle, momentText } from "./record";

const ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** One record: read it from the top, then confirm at the end. */
export function BookingScreen() {
  const { id } = useParams<{ id: string }>();
  const { data, setData, error, reload } = useLoad(() =>
    // A link that was cut: the server would name a field of the code.
    ID.test(id) ? getBooking(id) : Promise.reject(new ApiError(404, t("bookings.notFound"))),
  );
  const router = useRouter();
  // In the address, so a reload does not bring the menu back. The app shell hides it.
  const handover = useSearchParams().has("handover");
  const setHandover = (on: boolean) => {
    router.replace(`/bookings/${id}${on ? "?handover" : ""}`, { scroll: false });
    document.querySelector("h1")?.scrollIntoView({ block: "center" });
  };

  return (
    <Page
      title={t("bookings.record")}
      back={handover ? undefined : { href: "/bookings", label: t("bookings.back") }}
      text={data ? `${t("bookings.unit", { unit: data.unit })} · ${data.project}` : undefined}
      action={
        handover ? undefined : (
          <Button variant="ghost" className={cn(PILL, "max-md:hidden")} nativeButton={false} render={<Link href="/bookings" />}>
            <ArrowLeft />
            {t("bookings.back")}
          </Button>
        )
      }
    >
      {data ? <Record booking={data} onChange={setData} handover={handover} setHandover={setHandover} /> : error ? <LoadError text={error} retry={reload} /> : <Rows count={2} className="h-64" />}
    </Page>
  );
}

type RecordProps = {
  booking: Booking;
  onChange: (booking: Booking) => void;
  /** The buyer has the device: no menu, no other pages, no delete. */
  handover: boolean;
  setHandover: (on: boolean) => void;
};

function Record({ booking, onChange, handover, setHandover }: RecordProps) {
  const { home, status } = booking;
  const unit = inFeet(home.unit) ? "ft" : "m";
  const total = home.rooms.reduce((sum, room) => sum + areaOf(room), 0);

  return (
    <>
      {handover && status === "confirmed" && (
        <div role="status" className="panel flex gap-4 p-6 max-sm:flex-col sm:items-center">
          <HandHeart aria-hidden className="size-6 shrink-0 text-success" />
          <p className="min-w-0 text-xl break-words sm:flex-1">{t("bookings.thanks", { buyer: booking.buyer })}</p>
          <Button className={PILL} onClick={() => setHandover(false)}>{t("bookings.thanks.done")}</Button>
        </div>
      )}
      {status === "confirmed" ? <LockedNote booking={booking} /> : !handover && <Steps status={status} />}

      {/* The seller types the amount, so it shows after the buyer gave the device back. */}
      {status === "confirmed" && !handover && <BookingPayment booking={booking} onChange={onChange} />}

      <div className="grid items-start gap-4 lg:grid-cols-5">
        <div className="panel aspect-4/3 p-4 lg:col-span-3">
          <BookingPlan home={home} mirrored={booking.mirrored} label={t("bookings.plan", { unit: booking.unit })} />
        </div>
        <section aria-labelledby="booking-details" className="panel space-y-5 p-6 lg:col-span-2">
          <h2 id="booking-details" className="text-xl">{t("bookings.details")}</h2>
          <div>
            <p className="text-sm text-muted-foreground">{t("bookings.price")}</p>
            <p className="text-3xl font-medium tracking-tight break-words tabular-nums">{formatPrice(booking.price, booking.currency)}</p>
            {status === "builder" && <PriceNote booking={booking} />}
          </div>
          <dl className="divide-y divide-border text-sm">
            <Fact label={t("bookings.buyer")}>{booking.buyer}</Fact>
            <Fact label={t("bookings.builder")}>{booking.builder}</Fact>
            <Fact label={t("bookings.project")}>
              <span className="inline-flex flex-wrap items-center justify-end gap-2">
                {booking.project}
                {booking.is_sample && <SampleBadge />}
              </span>
            </Fact>
            {booking.address && <Fact label={t("bookings.address")}>{booking.address}</Fact>}
            <Fact label={t("bookings.create.unit")}>
              {t("bookings.unit", { unit: booking.unit })}
              {booking.mirrored && ` (${en.units.mirrored})`}
            </Fact>
            <Fact label={t("bookings.floor")}>{en.units.floor(booking.floor)}</Fact>
          </dl>
          {!handover && (
            <Button variant="outline" className={PILL} nativeButton={false} render={<Link href={`/leads?lead=${booking.lead_id}`} />}>
              {t("bookings.lead")}
            </Button>
          )}
        </section>
      </div>

      <section aria-labelledby="booking-sizes" className="panel space-y-4 p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 id="booking-sizes" className="text-xl">{t("bookings.sizes")}</h2>
            <p className="text-sm text-muted-foreground">
              {t("bookings.sizes.total", { count: home.rooms.length, area: formatArea(total, unit) })}
            </p>
          </div>
          {booking.builder_confirmed_at && (
            <Badge className="h-auto bg-success/15 py-1 whitespace-normal text-success">
              <Check aria-hidden />
              {t("bookings.sizes.confirmed", {
                name: booking.builder_confirmed_by ?? booking.builder,
                time: momentText(booking.builder_confirmed_at, booking.time_zone),
              })}
            </Badge>
          )}
        </div>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t("bookings.sizes.room")}</TableHead>
              <TableHead className="text-right">{t("bookings.sizes.size")}</TableHead>
              <TableHead className="text-right">{t("bookings.sizes.area")}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {home.rooms.map((room) => {
              const box = boxOf(room);
              const size = `${lengthText(box.width, home.unit)} × ${lengthText(box.depth, home.unit)}`;
              return (
                <TableRow key={room.id}>
                  <TableCell className="whitespace-normal">{room.name}</TableCell>
                  <TableCell className="text-right whitespace-normal tabular-nums">
                    {isRectangle(room) ? size : (
                      <>
                        {t("bookings.sizes.upTo", { size })}
                        <span className="block text-muted-foreground">{t("bookings.sizes.notRectangle")}</span>
                      </>
                    )}
                  </TableCell>
                  <TableCell className="text-right text-muted-foreground tabular-nums">{formatArea(areaOf(room), unit)}</TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </section>

      {status !== "confirmed" && (
        <Confirm key={`${status}${handover}`} booking={booking} onChange={onChange} handover={handover} setHandover={setHandover} />
      )}
    </>
  );
}

/** Only for the builder, before the first confirmation: a typing mistake is locked for good later. */
function PriceNote({ booking }: { booking: Booking }) {
  const { unit_price: price, unit_currency: currency } = booking;
  if (!price || (price === booking.price && (currency ?? booking.currency) === booking.currency)) return null;
  return (
    <p className="mt-2 flex items-start gap-1.5 text-sm">
      <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0 text-warning" />
      {t("bookings.price.unit", { price: formatPrice(price, currency ?? booking.currency) })}
    </p>
  );
}

const Fact = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="flex justify-between gap-4 py-2.5">
    <dt className="shrink-0 text-muted-foreground">{label}</dt>
    <dd className="min-w-0 text-right break-words">{children}</dd>
  </div>
);

function Steps({ status }: { status: "builder" | "buyer" }) {
  const now = status === "builder" ? 1 : 2;
  return (
    <ol aria-label={t("bookings.steps")} className="panel flex flex-wrap items-center justify-between gap-4 p-4 max-sm:flex-col max-sm:items-stretch">
      {(["copy", "builder", "buyer"] as const).map((step, index) => (
        <li key={step} aria-current={index === now ? "step" : undefined} className="flex items-center gap-3">
          <span
            className={cn(
              "flex size-8 shrink-0 items-center justify-center rounded-full text-sm font-medium",
              index < now ? "bg-success/15 text-success" : index === now ? "bg-foreground text-background" : "bg-surface-2 text-muted-foreground",
            )}
          >
            {index < now ? <Check aria-label={t("bookings.step.done")} className="size-4" /> : index + 1}
          </span>
          <span className={cn("text-sm", index > now && "text-muted-foreground")}>
            {t(`bookings.step.${step}`)}
            {index === now && <span className="text-muted-foreground"> · {t("bookings.step.now")}</span>}
          </span>
          {index === now && (
            <Button
              variant="outline"
              className={cn(PILL, "ml-auto")}
              onClick={() => {
                const target = document.getElementById("booking-confirm");
                target?.scrollIntoView({ block: "center" });
                target?.focus({ preventScroll: true });
              }}
            >
              <ArrowDown />
              {t("bookings.step.go")}
            </Button>
          )}
        </li>
      ))}
    </ol>
  );
}

const LockedNote = ({ booking }: { booking: Booking }) => (
  <div role="status" className="panel flex items-center gap-4 p-5">
    <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-success/15 text-success">
      <Lock aria-hidden className="size-5" />
    </span>
    <div className="min-w-0">
      <p className="font-medium text-success">{t("bookings.locked")}</p>
      <p className="text-sm">
        {t("bookings.locked.text", {
          time: momentText(booking.buyer_confirmed_at ?? "", booking.time_zone),
          zone: booking.time_zone ?? "",
        })}
      </p>
      {/* The server compares the saved hash at each read. The code itself says nothing to a person. */}
      <p className={cn("mt-1 flex items-start gap-1.5 text-sm", booking.unchanged ? "text-muted-foreground" : "text-destructive")}>
        {booking.unchanged ? <ShieldCheck aria-hidden className="mt-0.5 size-4 shrink-0" /> : <ShieldAlert aria-hidden className="mt-0.5 size-4 shrink-0" />}
        {t(booking.unchanged ? "bookings.unchanged" : "bookings.changed")}
      </p>
    </div>
  </div>
);

/** The last part of a draft: the builder first, then the buyer on the same device. */
function Confirm({ booking, onChange, handover, setHandover }: RecordProps) {
  const router = useRouter();
  // The seller hands the device over with a button, so the buyer never holds it with the menu open.
  const mustHandOver = booking.status === "buyer" && !handover;
  const buyerTurn = booking.status === "buyer" && handover;
  const [agreed, setAgreed] = useState(false);
  const [missing, setMissing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [deleting, setDeleting] = useState(false);

  async function save() {
    if (buyerTurn && !agreed) return setMissing(true);
    setSaving(true);
    setError("");
    try {
      onChange(await (buyerTurn ? confirmAsBuyer(booking.id) : confirmAsBuilder(booking.id)));
      notify.success(t(buyerTurn ? "bookings.locked" : "bookings.builder.done"));
      // The note "Confirmed and locked" is at the top. A part of the page scrolls, not the window.
      if (buyerTurn) document.querySelector("h1")?.scrollIntoView({ block: "center" });
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      setSaving(false);
    }
  }

  return (
    <section aria-labelledby="booking-confirm" className="panel space-y-5 p-6">
      <div className="space-y-1">
        <h2 id="booking-confirm" tabIndex={-1} className="text-xl break-words outline-none">
          {buyerTurn
            ? t("bookings.buyer.agreeTitle", { buyer: booking.buyer })
            : mustHandOver
              ? t("bookings.buyer.title", { buyer: booking.buyer })
              : t("bookings.builder.title")}
        </h2>
        <p className="text-sm text-muted-foreground">
          {buyerTurn
            ? t("bookings.buyer.text")
            : mustHandOver
              ? t("bookings.handover.text")
              : t("bookings.builder.text", { builder: booking.builder })}
        </p>
      </div>
      {buyerTurn && (
        <div className="space-y-2">
          <div className="flex items-start gap-3">
            <Checkbox
              id="booking-agree"
              checked={agreed}
              aria-invalid={missing}
              aria-describedby={missing ? "booking-agree-missing" : undefined}
              className="mt-0.5"
              onCheckedChange={(next) => {
                setAgreed(next === true);
                setMissing(false);
              }}
            />
            <Label htmlFor="booking-agree" className="block min-w-0 leading-normal font-normal break-words">
              {t("bookings.buyer.agree", { buyer: booking.buyer, price: formatPrice(booking.price, booking.currency) })}
            </Label>
          </div>
          {missing && <p id="booking-agree-missing" role="alert" className="text-sm text-destructive">{t("bookings.buyer.agree.missing")}</p>}
        </div>
      )}
      {error && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      <div className="flex flex-wrap items-center gap-3">
        {mustHandOver ? (
          <Button className={PILL} onClick={() => setHandover(true)}>
            {t("bookings.handover.start")}
            <ArrowRight />
          </Button>
        ) : (
          <Button className={PILL} disabled={saving} onClick={save}>
            {saving ? <Spinner /> : buyerTurn ? <Lock /> : <Check />}
            {t(buyerTurn ? "bookings.buyer.save" : "bookings.builder.save")}
          </Button>
        )}
        {buyerTurn && <p className="text-sm text-muted-foreground">{t("bookings.buyer.final")}</p>}
        <Button
          variant="ghost"
          className={cn(PILL, "text-muted-foreground sm:ml-auto")}
          disabled={saving}
          onClick={() => (buyerTurn ? setHandover(false) : setDeleting(true))}
        >
          {!buyerTurn && <Trash2 />}
          {t(buyerTurn ? "bookings.handover.stop" : "bookings.delete")}
        </Button>
      </div>
      <DeleteDialog
        open={deleting}
        title={t("bookings.delete.title")}
        text={t("bookings.delete.text")}
        onOpenChange={setDeleting}
        onDelete={async () => {
          await deleteBooking(booking.id);
          notify.success(t("bookings.deleted"));
          router.replace(`/leads?lead=${booking.lead_id}`);
        }}
      />
    </section>
  );
}
