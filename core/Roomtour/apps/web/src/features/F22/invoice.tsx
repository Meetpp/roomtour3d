"use client";

import { useEffect } from "react";
import { createPortal } from "react-dom";
import type { Billing, BillingPayment, PaymentInvoice } from "@/api";
import { t } from "@/messages";
import { Logo } from "@/components/shell/logo";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { currencyName, day, money } from "./billing";
import { monthsText } from "./edit-values";

const SUPPORT = process.env.NEXT_PUBLIC_SUPPORT_EMAIL ?? "";

// Only this sheet prints, and always as dark text on white paper, also in the dark theme. The colours are
// the ones that the browser has for a light page. The margin is in the sheet, because a margin of the page
// makes Chrome print the address and the time in it.
const PAPER = `@media print {
  @page { margin: 0 }
  html { color-scheme: light !important }
  html, body { height: auto !important; min-height: 0 !important; background: Canvas !important }
  body > :not([data-invoice]) { display: none !important }
  [data-invoice] { color: CanvasText; --foreground: CanvasText; --muted-foreground: GrayText; --border: GrayText }
}`;

/** One paid payment as a sheet of paper. A person never sees it on the screen, only in the print window. */
export function Invoice({
  payment,
  invoice,
  business,
  days,
  onPrinted,
}: {
  payment: BillingPayment;
  invoice: PaymentInvoice;
  /** The business that paid. Undefined for a person who works alone. */
  business?: string;
  days: Billing["plan_days"];
  onPrinted: () => void;
}) {
  // The title of the page is the name of the file, when the person saves it as a PDF.
  useEffect(() => {
    const title = document.title;
    document.title = t("invoice.file", { number: invoice.number });
    window.addEventListener("afterprint", onPrinted);
    return () => {
      document.title = title;
      window.removeEventListener("afterprint", onPrinted);
    };
  }, [invoice.number, onPrinted]);

  const amount = money(payment.amount, payment.currency);
  const isPlan = invoice.kind === "plan";
  const months = invoice.months ?? 1;
  const currency = t("invoice.currency", { name: currencyName(payment.currency), code: payment.currency.code });

  return createPortal(
    <div data-invoice className="hidden space-y-10 p-12 text-sm print:block">
      <style>{PAPER}</style>

      <div className="flex items-start justify-between gap-6">
        <div>
          <p className="flex items-center gap-2 text-xl font-medium tracking-tight">
            <Logo />
            {t("invoice.seller")}
          </p>
          <p className="mt-1 text-muted-foreground">{t("invoice.site")}</p>
          {SUPPORT && <p className="text-muted-foreground">{SUPPORT}</p>}
        </div>
        <div className="text-right">
          <h1 className="text-3xl">{t("invoice.title")}</h1>
          <p className="mt-1 text-muted-foreground">{t("invoice.test")}</p>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-6">
        <div className="min-w-0 space-y-0.5 break-words">
          <p className="text-muted-foreground">{t("invoice.to")}</p>
          <p className="text-base font-medium">{business ?? invoice.paid_by}</p>
          {business && <p>{t("invoice.paidBy", { name: invoice.paid_by })}</p>}
          <p>{invoice.email}</p>
        </div>
        <dl className="grid grid-cols-[auto_auto] content-start justify-end gap-x-6 gap-y-1">
          <dt className="text-muted-foreground">{t("invoice.number")}</dt>
          <dd className="text-right tabular-nums">{invoice.number}</dd>
          <dt className="text-muted-foreground">{t("invoice.date")}</dt>
          <dd className="text-right tabular-nums">{day(payment.paid_at)}</dd>
          <dt className="text-muted-foreground">{t("invoice.status")}</dt>
          <dd className="text-right">{t("invoice.paid")}</dd>
        </dl>
      </div>

      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="px-0">{t("invoice.item")}</TableHead>
            <TableHead className="px-0 text-right">{t("invoice.amount")}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          <TableRow>
            <TableCell className="px-0 py-4 whitespace-normal">
              <p className="font-medium">{isPlan ? t("invoice.plan", { name: payment.name }) : payment.name}
                {months > 1 && `, ${monthsText(months)}`}</p>
              <p className="text-muted-foreground">
                {isPlan
                  ? t("billing.plan.gives", { credits: invoice.credits.toLocaleString("en-US"), days: days * months })
                  : t("invoice.pack")}
              </p>
            </TableCell>
            <TableCell className="px-0 py-4 text-right align-top tabular-nums">{amount}</TableCell>
          </TableRow>
        </TableBody>
        <TableFooter className="bg-transparent">
          <TableRow className="text-base">
            <TableCell className="px-0 py-4">{t("invoice.total")}</TableCell>
            <TableCell className="px-0 py-4 text-right tabular-nums">{amount}</TableCell>
          </TableRow>
        </TableFooter>
      </Table>

      <div className="space-y-1 text-muted-foreground">
        <p>{t("invoice.reference", { reference: invoice.reference })}</p>
        <p>{currency}</p>
        <p>{t("invoice.testText")}</p>
      </div>
    </div>,
    document.body,
  );
}
