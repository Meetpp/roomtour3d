"use client";

import { useEffect, useEffectEvent, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Move, X } from "lucide-react";
import { connectVisitor, getReceiver, sendInterest, type Receiver } from "@/api";
import { cn } from "@/lib/utils";
import { t } from "@/messages";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { countryName } from "../auth/countries";
import { hasAsked, rememberAsked, setConsent, sharedFrom, visitorId, type Place } from "../F13/tracking";
import { ConsentNotice, useConsent } from "../F13/visit-tracker";
import { CountryCode } from "./country-code";
import { checkInterest, EMAIL_MAX, internationalPhone, NAME_MAX, PHONE_MAX, type InterestForm } from "./leads";
import { guessCountry } from "./phone-countries";
import { useMovable } from "./use-movable";

type Home = Place & { name: string };

// The homes where this page already showed the form, so it never asks two times.
const asked = new Set<string>();
// Requests that a buyer sent before the answer about cookies. They live until the page closes.
const unconnected = new Map<string, string>();

/** The question under a shared home. It opens the form that makes a lead. */
export function InterestBar({ home }: { home: Home }) {
  const id = "link" in home ? home.link : home.homeId;
  return <Bar key={id} id={id} home={home} />;
}

function Bar({ id, home }: { id: string; home: Home }) {
  const router = useRouter();
  const consent = useConsent();
  const [receiver, setReceiver] = useState<Receiver | null>(null);
  const [open, setOpen] = useState(false);
  // The buyer already sent the form, now or in an earlier visit.
  const [sent, setSent] = useState(() => hasAsked(id));
  // What the buyer typed, so closing the form by mistake loses nothing. It lives until the page closes.
  const [typed, setTyped] = useState<InterestForm | null>(null);
  const { cardProps, handleProps } = useMovable(consent);
  // The page that the buyer wanted to open when we asked.
  const [next, setNext] = useState<string | null>(null);

  useEffect(() => {
    const from = sharedFrom("link" in home ? { link: id } : { homeId: id });
    // With no answer the form shows. The API checks the same rule again when it gets the form.
    getReceiver(from).then(setReceiver, () => setReceiver("open"));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `id` says which home it is.
  }, [id]);

  // The buyer accepted after the form, so the team can see what this buyer opened.
  useEffect(() => {
    const request = unconnected.get(id);
    const visitor = visitorId();
    if (consent !== "yes" || !request || !visitor) return;
    unconnected.delete(id);
    rememberAsked(id);
    // It must never disturb the buyer. The request itself is already saved.
    connectVisitor(request, visitor).catch(() => unconnected.set(id, request));
  }, [consent, id]);

  function show(shown: boolean) {
    setOpen(shown);
    if (shown) asked.add(id);
    else if (next) router.push(next);
  }

  const mayAsk = () => !sent && !asked.has(id);
  useLeaving(receiver === "open", mayAsk, (address) => {
    if (!mayAsk()) return false;
    setNext(address);
    show(true);
    return true;
  });

  if (receiver === "own" || receiver === "closed") {
    return (
      <div className="sticky bottom-0 z-10 shrink-0 border-t border-border bg-background px-4 py-3">
        <p className="text-sm text-muted-foreground">{t(`interest.${receiver}`)}</p>
      </div>
    );
  }

  if (!receiver) return null;

  return (
    // A bar on a phone. On a wider screen it is a card over the home, above the labels in the corner of the
    // 3D view. The empty height lets a person scroll the end of the page out from under the card.
    <div className={cn("pointer-events-none sticky bottom-0 z-10 shrink-0 sm:h-36", "homeId" in home && "lg:h-0")}>
      <div
        {...cardProps}
        className={cn(
          "pointer-events-auto border-t border-border bg-background sm:absolute sm:right-8 sm:bottom-16 sm:max-h-[calc(100dvh-5rem)] sm:overflow-y-auto sm:rounded-2xl sm:border sm:bg-surface-2 sm:shadow-float",
          "sm:translate-x-(--card-x) sm:translate-y-(--card-y) sm:cursor-grab sm:select-none sm:active:cursor-grabbing",
          (sent || !consent) && "sm:w-96",
        )}
      >
        {/* On a phone there is room for one question at a time, or the bar covers the tabs of the home. */}
        <div className={cn("flex items-center gap-4 px-4 py-3", !consent && "max-sm:hidden sm:flex-col sm:items-stretch sm:p-5")}>
          <div className="min-w-0 flex-1">
            <p className={cn("font-medium", !consent && "pr-8")}>{sent ? t("interest.asked") : t("interest.question", { home: home.name })}</p>
            {consent ? (
              <Button variant="link" className="h-control px-0 text-muted-foreground" onClick={() => setConsent(null)}>
                {t("consent.change")}
              </Button>
            ) : (
              !sent && <p className="text-sm text-muted-foreground">{t("interest.hint")}</p>
            )}
          </div>
          <Dialog open={open} onOpenChange={show}>
            <DialogTrigger render={<Button variant={sent ? "outline" : "default"} className="h-control shrink-0 rounded-full px-5" />}>
              {t(sent ? "interest.again" : "interest.button")}
            </DialogTrigger>
            <DialogContent showCloseButton={false} className="max-h-dvh overflow-y-auto rounded-2xl p-6">
              <Form home={home} typed={typed} onType={setTyped} onSent={(request) => { if (!visitorId()) unconnected.set(id, request); rememberAsked(id); setSent(true); setTyped(null); }} />
              <DialogClose
                // Keep the focus in the box: a message that appears now would move this button away from the click.
                onMouseDown={(event) => event.preventDefault()}
                render={<Button variant="ghost" aria-label={t("interest.close")} className="absolute top-2 right-2 h-control w-control rounded-full" />}
              >
                <X className="size-4" />
              </DialogClose>
            </DialogContent>
          </Dialog>
          <Button
            {...handleProps}
            variant="ghost"
            aria-label={t("interest.move")}
            className={cn("h-control w-control shrink-0 cursor-grab touch-none rounded-full text-muted-foreground active:cursor-grabbing max-sm:hidden", consent ? "-ml-2" : "absolute top-2 right-2")}
          >
            <Move className="size-4" />
          </Button>
        </div>
        <ConsentNotice />
      </div>
    </div>
  );
}

/**
 * Calls `ask` when the buyer leaves: the mouse goes to the tabs of the browser, or a link opens
 * another page of the app. A link waits when `ask` returns true. A browser does not tell a page
 * that a phone closes its tab, so nothing can ask there.
 *
 * For the Back button, the first tap adds the same page to the history one more time. The first Back
 * then stays here and asks. When there is nothing to ask, it goes back at once, as the person expects.
 */
function useLeaving(active: boolean, mayAsk: () => boolean, ask: (address: string | null) => boolean) {
  const onLeave = useEffectEvent(ask);
  const canAsk = useEffectEvent(mayAsk);
  useEffect(() => {
    if (!active) return;
    let held = false;
    let address = location.href;
    // The choice of a plan is in the address, so the page must keep it after Back.
    const remember = () => setTimeout(() => (address = location.href));
    const onBack = () => {
      if (!held) return;
      held = false;
      if (onLeave(null)) history.replaceState(null, "", address);
      else history.back();
    };
    const onOut = (event: MouseEvent) => {
      if (!event.relatedTarget && !event.buttons && event.clientY <= 0) onLeave(null);
    };
    const onClick = (event: MouseEvent) => {
      remember();
      const link = (event.target as Element).closest<HTMLAnchorElement>("a[href]");
      const opensElsewhere = event.button || event.metaKey || event.ctrlKey || event.shiftKey || link?.target;
      if (!link || opensElsewhere || link.origin !== location.origin || link.pathname === location.pathname) {
        // A browser skips an entry that a page adds before the person touches the page.
        if (!held && canAsk()) {
          held = true;
          history.pushState(null, "", location.href);
        }
        return;
      }
      if (!onLeave(link.pathname + link.search)) return;
      event.preventDefault();
      event.stopPropagation();
    };
    document.addEventListener("mouseout", onOut);
    document.addEventListener("click", onClick, true); // Before the link itself.
    document.addEventListener("change", remember);
    window.addEventListener("popstate", onBack);
    return () => {
      document.removeEventListener("mouseout", onOut);
      document.removeEventListener("click", onClick, true);
      document.removeEventListener("change", remember);
      window.removeEventListener("popstate", onBack);
    };
  }, [active]);
}

/** Marks a required box. A screen reader says "required" from the box itself. */
const Star = () => <span aria-hidden="true">*</span>;

type FormProps = { home: Home; typed: InterestForm | null; onType: (form: InterestForm) => void; onSent: (request: string) => void };

// The dialog removes this when it closes, so the bar keeps the text.
function Form({ home, typed, onType, onSent }: FormProps) {
  const [empty] = useState<InterestForm>(() => ({ name: "", email: "", phone: "", country: guessCountry(), agreed: false }));
  const form = typed ?? empty;
  const [left, setLeft] = useState<Partial<Record<keyof InterestForm, true>>>({});
  const [sent, setSent] = useState(false);
  const [sending, setSending] = useState(false);
  const [failed, setFailed] = useState("");

  // The button waits for a correct form, so each box says what is wrong when the buyer leaves it.
  // The message goes away when the buyer types in the box again.
  const wrong = checkInterest(form);
  const ready = Object.keys(wrong).length === 0;
  const onlyTheBox = wrong.agreed && Object.keys(wrong).length === 1;
  const errors: typeof wrong = {
    name: left.name && wrong.name,
    phone: left.phone && wrong.phone,
    email: left.email && wrong.email,
  };

  const edit = (change: Partial<InterestForm>) => {
    onType({ ...form, ...change });
    setLeft((old) => ({ ...old, ...Object.fromEntries(Object.keys(change).map((box) => [box, undefined])) }));
    setFailed("");
  };

  const leave = (...boxes: (keyof InterestForm)[]) =>
    setLeft((old) => ({ ...old, ...Object.fromEntries(boxes.map((box) => [box, true])) }));

  async function send(event: FormEvent) {
    event.preventDefault();
    const phone = internationalPhone(form.phone, form.country);
    if (sending || !ready || !phone) return;
    setSending(true);
    setFailed("");
    try {
      const { request_id } = await sendInterest({
        ...sharedFrom(home),
        name: form.name.trim(),
        phone,
        email: form.email.trim() || null,
        agreed: form.agreed,
        visitor_id: visitorId(),
      });
      setSent(true);
      onSent(request_id);
    } catch (cause) {
      setFailed(cause instanceof Error ? cause.message : t("interest.error.send"));
    } finally {
      setSending(false);
    }
  }

  if (sent) {
    return (
      <>
        <DialogHeader>
          <DialogTitle>{t("interest.sent.title")}</DialogTitle>
          <DialogDescription role="status">{t("interest.sent.text")}</DialogDescription>
        </DialogHeader>
        <DialogClose render={<Button className="h-control rounded-full" />}>{t("interest.close")}</DialogClose>
      </>
    );
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle className="pr-8">{t("interest.title", { home: home.name })}</DialogTitle>
        <DialogDescription>{t("interest.text")}</DialogDescription>
      </DialogHeader>
      <form noValidate onSubmit={send} className="space-y-4">
        <Field data-invalid={!!errors.name}>
          <FieldLabel htmlFor="interest-name" className="gap-1">{t("interest.name")}<Star /></FieldLabel>
          <Input id="interest-name" required className="h-control" autoComplete="name" maxLength={NAME_MAX} value={form.name} aria-invalid={!!errors.name} onBlur={() => leave("name")} onChange={(e) => edit({ name: e.target.value })} />
          {errors.name && <FieldError>{t(`interest.error.name.${errors.name}`)}</FieldError>}
        </Field>
        <Field data-invalid={!!errors.phone}>
          <FieldLabel htmlFor="interest-phone" className="gap-1">{t("interest.phone")}<Star /></FieldLabel>
          <div className="flex gap-2">
            <CountryCode value={form.country} onChange={(country) => edit({ country })} />
            <Input id="interest-phone" required type="tel" className="h-control" autoComplete="tel" maxLength={PHONE_MAX} value={form.phone} aria-invalid={!!errors.phone} onBlur={() => leave("phone")} onChange={(e) => edit({ phone: e.target.value })} />
          </div>
          {errors.phone && (
            <FieldError>
              {errors.phone === "wrong" && form.phone.trim().startsWith("+")
                ? t("interest.error.phone.code")
                : t(`interest.error.phone.${errors.phone}`, { country: countryName(form.country) })}
            </FieldError>
          )}
        </Field>
        <Field data-invalid={errors.email}>
          <FieldLabel htmlFor="interest-email">{t("interest.email")}</FieldLabel>
          <Input id="interest-email" type="email" className="h-control" autoComplete="email" maxLength={EMAIL_MAX} value={form.email} aria-invalid={errors.email} onFocus={() => leave("name", "phone")} onBlur={() => leave("email")} onChange={(e) => edit({ email: e.target.value })} />
          {errors.email && <FieldError>{t("interest.error.email")}</FieldError>}
        </Field>
        <div className="flex min-h-control items-start gap-3 text-sm">
          <Checkbox
            id="interest-agree"
            required
            className="mt-0.5"
            checked={form.agreed}
            aria-describedby="interest-agree-hint"
            onCheckedChange={(agreed) => {
              edit({ agreed });
              // A box that the buyer skipped says now what is missing.
              leave("name", "phone", "email");
            }}
          />
          <p>
            <label htmlFor="interest-agree" className="cursor-pointer">{t("interest.agree")}<Star /></label>{" "}
            {/* A new tab, so the buyer keeps the form. */}
            <a href="/privacy" target="_blank" rel="noreferrer" className="rounded-sm underline underline-offset-4 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">{t("interest.privacy")}</a>
          </p>
        </div>
        {failed && (
          <Alert variant="destructive"><AlertDescription>{failed}</AlertDescription></Alert>
        )}
        <Button type="submit" disabled={sending || !ready} className="h-control w-full rounded-full">
          {sending && <Spinner />}{t("interest.send")}
        </Button>
        {/* The line keeps its height, so the button does not move. */}
        <p id="interest-agree-hint" role="status" className="min-h-5 text-center text-sm text-muted-foreground">
          {onlyTheBox && t("interest.agree.missing")}
        </p>
      </form>
    </>
  );
}
