"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { format, parseISO } from "date-fns";
import { ArrowLeft, Clock, House, ListFilter, Mail, Phone, SearchX, UserCheck, X } from "lucide-react";
import { ApiError, changeLead, getLead, getLeadPage, type Lead, type LeadStatus, type Me } from "@/api";
import { ListPager } from "@/components/list-pager";
import { useListParams, useSearchBox } from "@/hooks/use-list-params";
import { usePaged } from "@/hooks/use-paged";
import { cn } from "@/lib/utils";
import { can } from "@/lib/permissions";
import { t } from "@/messages";
import { HeaderSearch, HeaderSelect } from "@/components/header-filters";
import { notify } from "@/components/notify";
import { IconHeading, InitialsDot } from "@/components/icon-heading";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { useMe } from "../auth/session";
import { BookingButton } from "../F14/create-booking";
import { lookedName } from "../F13/looked";
import { findHome } from "../F4-F8/home";
import { checkChange, lastDay, NOTE_MAX, startOf, STATUSES, type StatusChange } from "./leads";

const DOT: Record<LeadStatus, string> = {
  new: "bg-accent-3",
  discussion: "bg-foreground",
  hold: "bg-muted-foreground",
  issue: "bg-destructive",
  call_again: "bg-warning",
  booked: "bg-success",
};

/** A quiet line of a row, with its icon. */
const LINE = "flex items-start gap-2 text-muted-foreground [&>svg]:mt-0.5 [&>svg]:size-4 [&>svg]:shrink-0";

/** With the year only when it is not this year. */
const dayOf = (value: string) => {
  const date = parseISO(value);
  return format(date, date.getFullYear() === new Date().getFullYear() ? "d MMM" : "d MMM yyyy");
};
const dayTime = (value: string) => `${dayOf(value)}, ${format(parseISO(value), "HH:mm")}`;
const localNow = () => format(new Date(), "yyyy-MM-dd'T'HH:mm");

const Dot = ({ status }: { status: LeadStatus }) => (
  <span aria-hidden className={cn("size-2 shrink-0 rounded-full", DOT[status])} />
);

const ownerOf = (lead: Lead) => lead.owner ?? t("leads.noOwner");
/** The builder counts only for an agent: all other roles have one. */
const placeOf = (lead: Lead, me: Me | null) =>
  [homeOf(lead), me?.role === "agent" ? lead.business : ownerOf(lead)].filter(Boolean).join(" · ");
const homeOf = (lead: Lead) => lead.home_name ?? findHome(lead.home_id)?.name ?? lead.home_id;
const failure = (cause: unknown) => (cause instanceof Error ? cause.message : t("leads.error.load"));

const start = (lead: Lead) => startOf(lead, format(new Date(), "yyyy-MM-dd"));

function nextStep(lead: Lead) {
  if (lead.call_at) return t("leads.next.call_again", { time: dayTime(lead.call_at) });
  if (lead.booked_on) return t("leads.next.booked", { day: dayOf(lead.booked_on) });
  return t("leads.next.asked", { time: dayTime(lead.history[lead.history.length - 1].at) });
}

export function LeadsScreen() {
  // Sends a visitor who is not signed in to /login. The API checks the role again.
  const { me, error: signInError, reload } = useMe();
  // The page, the search and the status are in the address, and the server filters (GET /leads).
  const list = useListParams();
  const [search, setSearch] = useSearchBox(list);
  const { data, setData, error: failed, reload: load } = usePaged(getLeadPage, list.query, list.toPage, !!me);
  // The open lead is in the address (?lead=), so Back shows the list again and a colleague can get the link.
  // Null until the person picks one: the list then has the full width.
  const picked = list.params.get("lead");
  const pushed = useRef(false);
  const addressOf = (id: string | null) => {
    const params = new URLSearchParams(list.params.toString());
    if (id) params.set("lead", id);
    else params.delete("lead");
    return params.size ? `?${params}` : location.pathname;
  };
  // One step in the history for an open lead, however many leads the person looks at.
  const open = (id: string) => {
    if (picked) return history.replaceState(null, "", addressOf(id));
    pushed.current = true;
    history.pushState(null, "", addressOf(id));
  };
  const close = () => {
    if (pushed.current) history.back();
    else history.replaceState(null, "", addressOf(null));
  };
  // What a person typed and did not save yet, for each lead, so it is still there after a look at another lead.
  const [drafts, setDrafts] = useState<Record<string, StatusChange>>({});
  const setDraft = (lead: Lead, change: StatusChange | null) =>
    setDrafts((old) => {
      const drafts = { ...old };
      if (change && JSON.stringify(change) !== JSON.stringify(start(lead))) drafts[lead.id] = change;
      else delete drafts[lead.id];
      return drafts;
    });
  const shown = data?.items ?? [];
  // The counts are for the same search, over all statuses and pages.
  const countOf = (status: LeadStatus) => data?.counts[status] ?? 0;
  const all = Object.values(data?.counts ?? {}).reduce((sum, count) => sum + count, 0);
  const filtered = !!(list.q || list.status);
  // A picked lead stays open when its new status no longer fits the filter.
  const listed = shown.find((lead) => lead.id === picked);
  // A link can open a lead that is on another page of the list.
  const [linked, setLinked] = useState<{ id: string; lead?: Lead; error?: string } | null>(null);
  const missing = data && picked && !listed ? picked : null;
  useEffect(() => {
    if (!missing) return;
    let stale = false;
    getLead(missing).then(
      (lead) => !stale && setLinked({ id: missing, lead }),
      (error) =>
        !stale &&
        setLinked({
          id: missing,
          error: error instanceof ApiError && [400, 404].includes(error.status) ? t("leads.notFound") : failure(error),
        }),
    );
    return () => {
      stale = true;
    };
  }, [missing]);
  const found = missing && linked?.id === missing ? linked : null;
  const current = picked ? (listed ?? found?.lead) : undefined;
  const clear = () => {
    setSearch("");
    list.set({ q: "", status: "" });
  };

  const title = t(me?.role === "agent" ? "leads.title.mine" : "leads.title");
  const problem = signInError || (failed ? failure(failed) : "");
  // Nothing to search before the first lead.
  const hasList = !!data && !problem && (data.total > 0 || filtered);

  return (
    <div className="mx-auto w-full max-w-content space-y-6 px-6 pt-2 pb-10">
      {/* An open lead fills a phone, so the way back is an arrow beside the title, as in an app. */}
      {picked && (
        <div className="flex items-center gap-2 lg:hidden">
          <Button
            variant="ghost"
            size="icon"
            className="-ml-2 size-control shrink-0 rounded-full"
            aria-label={t("leads.back")}
            onClick={close}
          >
            <ArrowLeft className="size-5" />
          </Button>
          <h1 className="text-2xl">{title}</h1>
        </div>
      )}
      <div className={cn(picked && "max-lg:hidden")}>
        <IconHeading
          icon={UserCheck}
          title={title}
          count={hasList ? data.total : undefined}
          text={t("leads.text")}
          filters={
            hasList && (
              <div role="search" className="flex w-full gap-2 max-sm:flex-col">
                <HeaderSearch
                  id="leads-search"
                  label={t("leads.search")}
                  placeholder={t("leads.search.example")}
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                />
                <HeaderSelect
                  id="leads-filter"
                  label={t("leads.status")}
                  icon={ListFilter}
                  className="shrink-0 sm:w-44"
                  value={list.status}
                  onValue={(status) => list.set({ status })}
                  options={[
                    { value: "", label: t("leads.filter.all") },
                    ...STATUSES.map((id) => ({
                      value: id,
                      label: t("leads.filter.status", { status: t(`leads.status.${id}`), count: countOf(id) }),
                    })),
                  ]}
                />
                {/* The number beside the title shows it. This says each change to a screen reader. */}
                <p role="status" className="sr-only">{t("leads.shown", { shown: data.total, total: all })}</p>
              </div>
            )
          }
        />
      </div>

      {problem ? (
        <Alert variant="destructive">
          <AlertDescription className="space-y-3">
            <p>{problem}</p>
            <Button variant="outline" className="h-control rounded-full px-5" onClick={signInError ? reload : load}>
              {t("leads.retry")}
            </Button>
          </AlertDescription>
        </Alert>
      ) : !data ? (
        <div role="status" aria-label={t("leads.loading")} className={cn("grid gap-4", picked && "lg:grid-cols-5")}>
          <Skeleton className={cn("h-64 rounded-2xl", picked && "lg:col-span-2")} />
          {picked && <Skeleton className="h-96 rounded-2xl max-lg:hidden lg:col-span-3" />}
        </div>
      ) : data.total === 0 && !filtered ? (
        <Empty className="panel">
          <EmptyHeader>
            <EmptyMedia variant="icon"><UserCheck /></EmptyMedia>
            <EmptyTitle>{t("leads.empty.title")}</EmptyTitle>
            <EmptyDescription>{t("leads.empty.text")}</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <>
        {shown.length === 0 && !picked ? (
          <Empty className="panel py-16">
            <EmptyHeader>
              <EmptyMedia variant="icon"><SearchX /></EmptyMedia>
              <EmptyTitle className="text-base break-words">
                {list.q ? t("leads.none.search", { search: list.q }) : t("leads.none.status")}
              </EmptyTitle>
              <EmptyDescription>{t(list.q ? "leads.none.search.hint" : "leads.none.status.hint")}</EmptyDescription>
            </EmptyHeader>
            <EmptyContent>
              <Button variant="secondary" className="h-control rounded-full px-5" onClick={clear}>
                {t(list.q ? "leads.clear" : "leads.showAll")}
              </Button>
            </EmptyContent>
          </Empty>
        ) : (
        <div className={cn("grid items-start gap-4", picked && "lg:grid-cols-5")}>
          <ul aria-label={t("leads.list")} className={cn("space-y-3", picked && "max-lg:hidden lg:col-span-2")}>
            {shown.map((lead) => (
              <li key={lead.id}>
                <button
                  type="button"
                  aria-pressed={lead === current}
                  onClick={() => open(lead.id)}
                  className={cn(
                    // Not "panel": its border and shadow would hide the selection and the focus ring.
                    "interactive flex w-full items-start gap-4 rounded-2xl border border-border bg-surface-1 p-4 text-left text-sm shadow-raised",
                    "focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                    lead === current && "lg:border-accent",
                    !picked && "lg:items-center lg:px-6",
                  )}
                >
                  <InitialsDot name={lead.name} />
                  <span
                    className={cn(
                      "block min-w-0 flex-1 space-y-1",
                      // With no open lead, a laptop shows each lead as one line over the full width.
                      !picked && "lg:flex lg:items-center lg:gap-6 lg:space-y-0 lg:*:min-w-0 lg:*:flex-1",
                    )}
                  >
                  <span className={cn("flex items-center justify-between gap-3", !picked && "lg:contents")}>
                    <span className={cn("truncate text-base font-medium", !picked && "lg:min-w-0 lg:flex-1")}>{lead.name}</span>
                    <span className={cn("flex shrink-0 items-center gap-2", !picked && "lg:order-last lg:w-28")}><Dot status={lead.status} />{t(`leads.status.${lead.status}`)}</span>
                  </span>
                  <span className={LINE}><House aria-hidden /><span className="min-w-0">{placeOf(lead, me)}</span></span>
                  <span className={LINE}><Clock aria-hidden /><span className="min-w-0">{nextStep(lead)}</span></span>
                  {drafts[lead.id] && <span className="block">{t("leads.unsaved")}</span>}
                  </span>
                </button>
              </li>
            ))}
          </ul>

          {picked && <div className="space-y-3 lg:col-span-3">
            {found?.error && (
              <Alert variant="destructive">
                <AlertDescription>{found.error}</AlertDescription>
              </Alert>
            )}
            {missing && !found && <Skeleton role="status" aria-label={t("leads.loading")} className="h-96 rounded-2xl" />}
            {/* The key clears the messages when another lead opens. The draft stays. */}
            {current && <LeadDetails
              key={current.id}
              lead={current}
              draft={drafts[current.id]}
              onDraft={(change) => setDraft(current, change)}
              showBuilder={me?.role === "agent"}
              canBook={can(me?.role, "create_booking")}
              onClose={close}
              onSaved={(saved) => {
                setLinked((old) => (old?.id === saved.id ? { id: saved.id, lead: saved } : old));
                setData((old) => old && { ...old, items: old.items.map((lead) => (lead.id === saved.id ? saved : lead)) });
              }}
            />}
          </div>}
        </div>
        )}
        <ListPager list={list} total={data.total} className={cn(picked && "max-lg:hidden")} />
        </>
      )}
    </div>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="break-words">{children}</dd>
    </div>
  );
}

/** Opens the phone app or a new email. */
function Contact({ href, icon, children }: { href: string; icon: ReactNode; children: string }) {
  return (
    <a
      href={href}
      className="flex min-h-control w-fit max-w-full items-center gap-2 rounded-lg text-accent underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:min-h-6 [&_svg]:size-4 [&_svg]:shrink-0"
    >
      {icon}<span className="min-w-0 break-words">{children}</span>
    </a>
  );
}

type DetailsProps = {
  lead: Lead;
  draft: StatusChange | undefined;
  onDraft: (change: StatusChange | null) => void;
  showBuilder: boolean;
  canBook: boolean;
  onClose: () => void;
  onSaved: (lead: Lead) => void;
};

function LeadDetails({ lead, draft, onDraft, showBuilder, canBook, onClose, onSaved }: DetailsProps) {
  // Only a role that can create a booking marks a lead as booked. A booked lead keeps the choice.
  // With a locked booking record it is the only choice. An older lead can still show a different status there.
  const statuses = STATUSES.filter((id) =>
    id === "booked" ? canBook || lead.status === "booked" : !lead.booking_locked || lead.status === id,
  );
  const stays = lead.booking_locked && lead.status === "booked";
  const change = draft ?? start(lead);
  const { status, date, time, bookedOn, note } = change;
  const [error, setError] = useState<ReturnType<typeof checkChange>>(null);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState("");

  const edit = (part: Partial<StatusChange>) => {
    onDraft({ ...change, ...part });
    setError(null);
    setFailed("");
  };

  async function save() {
    const wrong = checkChange(change, localNow());
    setError(wrong);
    if (wrong || saving || !draft) return;
    setSaving(true);
    setFailed("");
    try {
      const changed = await changeLead(lead.id, {
        status,
        call_at: status === "call_again" ? new Date(`${date}T${time}`).toISOString() : null,
        booked_on: status === "booked" ? bookedOn : null,
        note: note.trim() || null,
      });
      onDraft(null);
      onSaved(changed);
      notify.success(t("leads.saved"), { text: lead.name });
    } catch (cause) {
      setFailed(failure(cause));
    } finally {
      setSaving(false);
    }
  }

  const needsDate = status === "call_again" || status === "booked";
  const wrongDate = error === "date" || error === "past" || error === "far";

  return (
    <section aria-label={t("leads.details")} className="panel divide-y divide-border *:px-6 *:py-5">
      <div className="flex flex-wrap items-center gap-3">
        <InitialsDot name={lead.name} />
        <div className="min-w-0 flex-1">
          <h2 className="text-xl break-words">{lead.name}</h2>
          <p className="text-sm break-words text-muted-foreground">{homeOf(lead)}</p>
        </div>
        {/* A sample home has no units, so it has no booking record. */}
        {canBook && lead.home_name && <div className="max-sm:order-last max-sm:w-full max-sm:*:w-full"><BookingButton lead={lead} /></div>}
        <Button variant="ghost" size="icon" className="-mr-2 size-control shrink-0 rounded-full max-lg:hidden" aria-label={t("leads.close")} onClick={onClose}>
          <X className="size-5" />
        </Button>
      </div>

      <div>
        <dl className="grid gap-4 text-sm sm:grid-cols-2">
          <Fact label={t("leads.contact")}>
            {lead.phone && <Contact href={`tel:${lead.phone.replace(/[^\d+]/g, "")}`} icon={<Phone aria-label={t("leads.call")} />}>{lead.phone}</Contact>}
            {lead.email && <Contact href={`mailto:${encodeURIComponent(lead.email)}`} icon={<Mail aria-label={t("leads.email")} />}>{lead.email}</Contact>}
          </Fact>
          <Fact label={t("leads.owner")}>{ownerOf(lead)}</Fact>
          {showBuilder && lead.business && <Fact label={t("leads.business")}>{lead.business}</Fact>}
          <Fact label={t("leads.looked")}>
            {lead.looked?.length
              ? (
                <ul className="flex flex-wrap gap-2 pt-1">
                  {lead.looked.map((item) => (
                    <li key={lookedName(item)}>
                      <Badge variant="secondary" className="h-7 px-3 text-sm font-normal">
                        {t("leads.looked.item", { name: lookedName(item), count: item.clicks })}
                      </Badge>
                    </li>
                  ))}
                </ul>
              )
              : t(lead.looked ? "leads.looked.none" : "leads.looked.declined")}
          </Fact>
        </dl>
      </div>

      <form
        noValidate
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          save();
        }}
      >
        <div className="space-y-2">
          <h3 id="lead-status" className="text-base">{t("leads.status")}</h3>
          <ToggleGroup
            aria-labelledby="lead-status"
            value={[status]}
            onValueChange={([next]) => next && edit({ status: next as LeadStatus })}
            className="flex-wrap"
          >
            {statuses.map((id) => (
              <ToggleGroupItem
                key={id}
                value={id}
                variant="outline"
                className="h-control gap-2 rounded-full border-border px-4 transition-colors aria-pressed:border-border-strong aria-pressed:bg-surface-3"
              >
                <Dot status={id} />{t(`leads.status.${id}`)}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
          {stays && lead.booked_on && (
            <p className="text-sm text-muted-foreground">{t("leads.locked", { day: dayOf(lead.booked_on) })}</p>
          )}
        </div>

        {needsDate && !stays && (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field data-invalid={wrongDate}>
              <FieldLabel htmlFor="lead-date">{t(status === "booked" ? "leads.bookedOn" : "leads.callDate")}</FieldLabel>
              <Input id="lead-date" type="date" max={lastDay(localNow())} className="h-control" value={status === "booked" ? bookedOn : date} aria-invalid={wrongDate} onChange={(e) => edit(status === "booked" ? { bookedOn: e.target.value } : { date: e.target.value })} />
              {wrongDate && <FieldError>{t(`leads.error.${error}`)}</FieldError>}
            </Field>
            {status === "call_again" && (
              <Field data-invalid={error === "time"}>
                <FieldLabel htmlFor="lead-time">{t("leads.callTime")}</FieldLabel>
                <Input id="lead-time" type="time" className="h-control" value={time} aria-invalid={error === "time"} onChange={(e) => edit({ time: e.target.value })} />
                {error === "time" && <FieldError>{t("leads.error.time")}</FieldError>}
              </Field>
            )}
          </div>
        )}

        <Field>
          <FieldLabel htmlFor="lead-note">{t("leads.note")}</FieldLabel>
          <Input id="lead-note" className="h-control" value={note} maxLength={NOTE_MAX} placeholder={t("leads.note.example")} onChange={(e) => edit({ note: e.target.value })} />
        </Field>

        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" disabled={saving || !draft} className="h-control rounded-full px-5">
            {saving && <Spinner />}{t("leads.save")}
          </Button>
          <p role="status" className="text-sm text-muted-foreground">{draft && t("leads.unsaved")}</p>
        </div>
        {failed && (
          <Alert variant="destructive"><AlertDescription>{failed}</AlertDescription></Alert>
        )}
      </form>

      <div className="space-y-2">
        <h3 className="text-base">{t("leads.history")}</h3>
        <ol className="divide-y divide-border text-sm">
          {lead.history.map((item, index) => (
            <li key={lead.history.length - index} className="flex gap-4 py-3">
              <span className="w-28 shrink-0 text-muted-foreground tabular-nums">{dayTime(item.at)}</span>
              <span className="min-w-0 break-words">
                {t(`leads.status.${item.status}`)}
                {item.call_at && ` ${t("leads.history.on", { date: dayTime(item.call_at) })}`}
                {item.booked_on && ` ${t("leads.history.on", { date: dayOf(item.booked_on) })}`}
                {item.by && <span className="text-muted-foreground"> {t("leads.history.by", { name: item.by })}</span>}
                {item.note && <span className="block text-muted-foreground">{item.note}</span>}
              </span>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
