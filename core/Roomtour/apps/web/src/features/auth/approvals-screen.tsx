"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from "react";
import { Building2, CircleCheck, Inbox, RefreshCw } from "lucide-react";
import { IconHeading } from "@/components/icon-heading";
import { approveBusiness, getBusinessPage, rejectBusiness, type Business, type OrgStatus, type Page, type PageQuery } from "@/api";
import { ListPager } from "@/components/list-pager";
import { useListParams, useSearchBox } from "@/hooks/use-list-params";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { FieldError } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { useFormErrors } from "@/hooks/use-form-errors";
import { en } from "@/i18n/en";
import { answersOf } from "./business-fields";
import { dayOf, ErrorText, Waiting } from "./parts";
import { errorText, landingPath, useMe } from "./session";

const t = en.auth;
const STATUSES: OrgStatus[] = ["pending", "approved", "rejected"];


/** What the business told us: "Builder or developer · 2 to 5 · India". */
const about = (business: Business) =>
  answersOf(business)
    .map(([label, value]) => `${label}: ${value}`)
    .join(" · ");

export function ApprovalsScreen() {
  const router = useRouter();
  const { me, error, reload } = useMe();
  // The tab, the search and the page are in the address. The server filters and counts.
  const list = useListParams({ status: "pending" });
  const status = (STATUSES as string[]).includes(list.status) ? (list.status as OrgStatus) : "pending";
  const [query, setQuery] = useSearchBox(list);
  const [page, setPage] = useState<Page<Business> | null>(null);
  const toPage = useRef(list.toPage);
  useEffect(() => {
    toPage.current = list.toPage;
  });
  const asked = JSON.stringify(list.query);
  const [problem, setProblem] = useState("");
  const [done, setDone] = useState("");
  const [busy, setBusy] = useState("");
  const [rejecting, setRejecting] = useState<Business | null>(null);
  const isAdmin = me?.role === "platform_admin";

  const load = useCallback(async () => {
    setProblem("");
    try {
      const { page: number, size, q } = JSON.parse(asked) as PageQuery;
      const answer = await getBusinessPage(status, { page: number, size, q });
      const last = Math.max(1, Math.ceil(answer.total / answer.size));
      // The last business of the last page was approved: show the page before.
      if (answer.items.length === 0 && number > last) toPage.current(last);
      else setPage(answer);
    } catch (cause) {
      setProblem(errorText(cause));
    }
  }, [asked, status]);

  useEffect(() => {
    if (!me) return;
    if (!isAdmin) router.replace(landingPath(me));
    else load();
  }, [me, isAdmin, load, router]);

  if (!me || !isAdmin) return <Waiting error={error} retry={reload} />;

  /** With a reason: refuse. */
  async function decide(business: Business, reason?: string) {
    setBusy(business.id);
    setDone("");
    setRejecting(null);
    try {
      await (reason ? rejectBusiness(business.id, reason) : approveBusiness(business.id));
      setDone((reason ? t.rejected : t.approved)(business.name));
      await load();
    } catch (cause) {
      await load();
      setProblem(errorText(cause));
    }
    setBusy("");
  }

  const words = list.q;
  const rows = page?.items ?? [];

  const action = (business: Business) =>
    business.status === "pending" ? (
      <div className="flex gap-2">
        <Button
          variant="secondary"
          className="h-9 rounded-full px-4"
          disabled={busy !== ""}
          onClick={() => decide(business)}
        >
          {t.approve}
        </Button>
        <Button
          variant="ghost"
          className="h-9 rounded-full px-4 text-destructive"
          disabled={busy !== ""}
          onClick={() => setRejecting(business)}
        >
          {t.reject}
        </Button>
      </div>
    ) : (
      <Badge variant={business.status === "rejected" ? "destructive" : "secondary"}>
        {t.status[business.status]}
      </Badge>
    );

  return (
    <div className="mx-auto w-full max-w-content shrink-0 space-y-6 px-6 pt-2 pb-10">
      <IconHeading
        icon={Inbox}
        title={t.approvalsTitle}
        text={t.approvalsText}
        action={
          <Button variant="outline" className="h-control rounded-full px-4" onClick={load}>
            <RefreshCw />
            {t.refresh}
          </Button>
        }
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <Tabs className="w-full sm:w-auto" value={status} onValueChange={(value) => list.set({ status: value as OrgStatus })}>
          <TabsList className="w-full rounded-full sm:w-fit">
            {STATUSES.map((value) => (
              <TabsTrigger key={value} value={value} className="rounded-full px-1 sm:px-4">
                {t.status[value]}
                {page && <span className="text-muted-foreground">{page.counts[value] ?? 0}</span>}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
        <Input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={t.search}
          aria-label={t.search}
          className="h-9 rounded-full px-4 sm:max-w-xs"
        />
      </div>

      <ErrorText text={problem || error} />
      {done && (
        <Alert>
          <CircleCheck />
          <AlertDescription>{done}</AlertDescription>
        </Alert>
      )}

      {!page && !problem && (
        <div className="space-y-2" aria-label={t.loading}>
          {[0, 1, 2].map((row) => (
            <Skeleton key={row} className="h-14 w-full rounded-2xl" />
          ))}
        </div>
      )}

      {page && rows.length === 0 && (
        <Empty className="rounded-2xl bg-surface-1 py-12">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <Building2 />
            </EmptyMedia>
            <EmptyTitle>{words ? t.noMatchTitle : t.emptyTitle[status]}</EmptyTitle>
            <EmptyDescription>{words ? t.noMatchText : t.emptyText[status]}</EmptyDescription>
          </EmptyHeader>
        </Empty>
      )}

      {rows.length > 0 && (
        <>
          <div className="hidden overflow-hidden rounded-2xl bg-surface-1 px-2 lg:block">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t.columns.business}</TableHead>
                  <TableHead>{t.columns.applicant}</TableHead>
                  <TableHead>{t.columns.phone}</TableHead>
                  <TableHead>{t.columns.requested}</TableHead>
                  <TableHead>{t.columns.action}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((business) => (
                  <TableRow key={business.id}>
                    <TableCell className="py-3 whitespace-normal">
                      <p className="font-medium">{business.name}</p>
                      <p className="text-muted-foreground">{business.city}</p>
                      <p className="text-muted-foreground">{about(business)}</p>
                      {business.reason && <p className="break-words text-warning">{t.lastReason(business.reason)}</p>}
                    </TableCell>
                    <TableCell className="whitespace-normal">
                      <p>{business.owner_name}</p>
                      <p className="break-all text-muted-foreground">{business.owner_email}</p>
                    </TableCell>
                    <TableCell>{business.phone}</TableCell>
                    <TableCell>{dayOf(business.created_at)}</TableCell>
                    <TableCell>{action(business)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>

          <ul className="space-y-3 lg:hidden">
            {rows.map((business) => (
              <li key={business.id} className="space-y-3 rounded-2xl bg-surface-1 p-4 text-sm">
                <div>
                  <p className="font-medium">{business.name}</p>
                  <p className="break-words text-muted-foreground">
                    {business.city} · {business.phone}
                  </p>
                  <p className="break-words text-muted-foreground">{about(business)}</p>
                  {business.reason && <p className="break-words text-warning">{t.lastReason(business.reason)}</p>}
                </div>
                <p className="break-all text-muted-foreground">
                  {business.owner_name} · {business.owner_email}
                  <br />
                  {dayOf(business.created_at)}
                </p>
                {action(business)}
              </li>
            ))}
          </ul>
        </>
      )}
      {page && <ListPager list={list} total={page.total} />}

      <AlertDialog open={rejecting !== null} onOpenChange={(open) => !open && setRejecting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{rejecting && t.rejectTitle(rejecting.name)}</AlertDialogTitle>
            <AlertDialogDescription>{t.rejectText}</AlertDialogDescription>
          </AlertDialogHeader>
          {rejecting && <RejectForm onReject={(reason) => decide(rejecting, reason)} />}
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

/** The reason is required: without it the owner does not know what to correct. */
function RejectForm({ onReject }: { onReject: (reason: string) => void }) {
  const id = useId();
  const fields = useFormErrors();
  const problem = fields.errors.reason;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    if (fields.check(form)) onReject(String(new FormData(form).get("reason")).trim());
  }

  return (
    <form noValidate onSubmit={submit} onInput={fields.clear} className="space-y-4">
      <div className="space-y-2">
        <Label htmlFor={id}>{t.rejectReason}</Label>
        <Textarea
          id={id}
          name="reason"
          required
          maxLength={500}
          aria-invalid={!!problem}
          aria-describedby={problem ? `${id}-error` : undefined}
        />
        {problem && <FieldError id={`${id}-error`}>{problem}</FieldError>}
      </div>
      <AlertDialogFooter>
        <AlertDialogCancel className="h-10 rounded-full px-4">{t.cancel}</AlertDialogCancel>
        <Button type="submit" variant="destructive" className="h-10 rounded-full px-4">
          {t.reject}
        </Button>
      </AlertDialogFooter>
    </form>
  );
}
