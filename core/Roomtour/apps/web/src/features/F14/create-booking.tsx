"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { FileCheck, TriangleAlert } from "lucide-react";
import { createBooking, getBookingUnits, type Lead } from "@/api";
import { Choice, SearchChoice } from "@/components/choice";
import { notify } from "@/components/notify";
import { REQUIRED } from "@/components/required";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { formatPrice, useCurrencies, useSettings } from "@/features/architect-panel/settings";
import { errorText } from "@/features/auth/session";
import { LoadError, PILL, Rows, useLoad } from "@/features/F19/parts";
import { CreditNote } from "@/features/F22/credit-note";
import { useFormErrors } from "@/hooks/use-form-errors";
import { en } from "@/i18n/en";
import { t } from "@/messages";

/** On a lead (F20): opens its record, or the form that makes one. */
export function BookingButton({ lead }: { lead: Lead }) {
  const [open, setOpen] = useState(false);
  if (lead.booking_id) {
    return (
      <Button variant="outline" className={PILL} nativeButton={false} render={<Link href={`/bookings/${lead.booking_id}`} />}>
        <FileCheck />
        {t("bookings.open")}
      </Button>
    );
  }
  return (
    <>
      <Button variant="outline" className={PILL} onClick={() => setOpen(true)}>
        <FileCheck />
        {t("bookings.create")}
      </Button>
      {open && <CreateDialog lead={lead} onClose={() => setOpen(false)} />}
    </>
  );
}

function CreateDialog({ lead, onClose }: { lead: Lead; onClose: () => void }) {
  const router = useRouter();
  const { data, error: failed, reload } = useLoad(() => getBookingUnits(lead.id));
  const currencies = useCurrencies();
  const mine = useSettings().currency;
  const fields = useFormErrors();
  const [unitId, setUnitId] = useState("");
  const [price, setPrice] = useState("");
  const [picked, setPicked] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const chosen = data?.units.find((unit) => unit.id === unitId);
  const wrongUnit = unitId ? "" : fields.errors.unit;
  // Choosing a home fills in its price, so an old message about the price goes away.
  const wrongPrice = chosen?.price && price === String(chosen.price) ? "" : fields.errors.price;
  const currency = picked || mine || currencies[0][0];
  // A saved currency can be missing from the list.
  const choices = currencies.some(([code]) => code === currency) ? currencies : [[currency, currency], ...currencies];

  // A record is final, so another price or currency than the one of the home is said in words.
  const differs =
    !!chosen?.price && Number(price) > 0 && (Number(price) !== chosen.price || (!!chosen.currency && currency !== chosen.currency));

  function choose(id: string) {
    setUnitId(id);
    const unit = data?.units.find((one) => one.id === id);
    // The price of the home is a start. The agreed price can be different.
    setPrice(unit?.price ? String(unit.price) : "");
    if (unit?.currency) setPicked(unit.currency);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    if (saving || !fields.check(form)) return;
    setSaving(true);
    setError("");
    try {
      const buyer = String(new FormData(form).get("buyer"));
      const booking = await createBooking(lead.id, { unit_id: unitId, buyer, price: Number(price), currency });
      notify.success(t("bookings.created"), { text: t("bookings.unit", { unit: booking.unit }) });
      router.push(`/bookings/${booking.id}`);
    } catch (cause) {
      setError(errorText(cause));
      setSaving(false);
    }
  }

  const cancel = (
    <Button type="button" variant="outline" className={PILL} disabled={saving} onClick={onClose}>
      {t("bookings.create.cancel")}
    </Button>
  );

  return (
    <Dialog open onOpenChange={(open) => !open && !saving && onClose()}>
      <DialogContent className="rounded-2xl p-6 sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t("bookings.create")}</DialogTitle>
          <DialogDescription>{t("bookings.create.text")}</DialogDescription>
        </DialogHeader>
        {!data ? (
          failed ? <LoadError text={failed} retry={reload} /> : <Rows count={3} className="h-14" />
        ) : !data.units.some((unit) => !unit.blocked) ? (
          <>
            <div className="space-y-1">
              <p className="font-medium">{t("bookings.create.none.title")}</p>
              <p className="text-sm text-muted-foreground">{t("bookings.create.none.text", { project: data.project })}</p>
            </div>
            <DialogFooter className="gap-2">
              {cancel}
              <Button className={PILL} nativeButton={false} render={<Link href={`/projects/${lead.home_id}`} />}>
                {t("bookings.create.project")}
              </Button>
            </DialogFooter>
          </>
        ) : (
          <form noValidate onSubmit={submit} onInput={fields.clear} className="space-y-5">
            <FieldGroup className="gap-4">
              <Field data-invalid={!!wrongUnit}>
                <FieldLabel htmlFor="booking-unit" className={REQUIRED}>{t("bookings.create.unit")}</FieldLabel>
                <Choice
                  id="booking-unit"
                  name="unit"
                  missing={t("bookings.create.choose")}
                  value={unitId}
                  aria-invalid={!!wrongUnit}
                  onValue={choose}
                  options={[
                    { value: "", label: t("bookings.create.choose"), disabled: true },
                    ...data.units.map((unit) => ({
                      value: unit.id,
                      disabled: !!unit.blocked,
                      label:
                        t("bookings.create.option", { unit: unit.number, floor: en.units.floor(unit.floor) }) +
                        (unit.blocked ? ` (${t(`bookings.create.${unit.blocked}`)})` : ""),
                    })),
                  ]}
                />
                <FieldError>{wrongUnit}</FieldError>
              </Field>
              <Field data-invalid={!!fields.errors.buyer}>
                <FieldLabel htmlFor="booking-buyer" className={REQUIRED}>{t("bookings.create.buyer")}</FieldLabel>
                <Input id="booking-buyer" name="buyer" required maxLength={100} className="h-10" defaultValue={lead.name} aria-invalid={!!fields.errors.buyer} />
                <FieldError>{fields.errors.buyer}</FieldError>
              </Field>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field data-invalid={!!wrongPrice}>
                  <FieldLabel htmlFor="booking-price" className={REQUIRED}>{t("bookings.create.price")}</FieldLabel>
                  <Input
                    id="booking-price"
                    name="price"
                    type="number"
                    inputMode="decimal"
                    required
                    min={1}
                    max={100_000_000_000}
                    step="0.01"
                    className="h-10"
                    value={price}
                    aria-invalid={!!wrongPrice}
                    onChange={(event) => setPrice(event.target.value)}
                  />
                  <FieldError>{wrongPrice}</FieldError>
                </Field>
                <Field>
                  <FieldLabel htmlFor="booking-currency" className={REQUIRED}>{t("bookings.create.currency")}</FieldLabel>
                  <SearchChoice
                    id="booking-currency"
                    value={currency}
                    onValue={setPicked}
                    options={choices.map(([code, name]) => ({ value: code, label: code === name ? code : `${code}, ${name}` }))}
                  />
                </Field>
              </div>
              {differs && chosen?.price && (
                <Alert role="status">
                  <TriangleAlert className="text-warning" />
                  <AlertDescription>
                    {t("bookings.price.differs", {
                      unit: formatPrice(chosen.price, chosen.currency ?? currency),
                      agreed: formatPrice(Number(price), currency),
                    })}
                  </AlertDescription>
                </Alert>
              )}
            </FieldGroup>
            <CreditNote action="booking_record" reference={lead.id} />
            {error && (
              <Alert variant="destructive">
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            )}
            <DialogFooter className="gap-2">
              {cancel}
              <Button type="submit" className={PILL} disabled={saving}>
                {saving && <Spinner />}
                {t("bookings.create.save")}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
