"use client";

import { MailPlus } from "lucide-react";
import type { InvitationRecord, InvitationStatus, Page, Role } from "@/api";
import { ListPager } from "@/components/list-pager";
import { useListParams, useSearchBox } from "@/hooks/use-list-params";
import { Choice } from "@/components/choice";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { en } from "@/i18n/en";

const t = en.invitations;
const STATUSES: InvitationStatus[] = ["pending", "accepted", "expired", "revoked", "replaced"];
// Every role a business invites. The server filters, so the list cannot come from one page of rows.
const ROLES: Role[] = ["admin", "architect", "executive", "agent"];
const BADGE = {
  pending: "outline",
  accepted: "secondary",
  expired: "secondary",
  revoked: "destructive",
  replaced: "secondary",
} as const;

const moment = (value: string) =>
  new Date(value).toLocaleString(undefined, {
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  });

/** What happened last to an invitation, or what happens next. */
function outcome(row: InvitationRecord): string {
  if (row.status === "accepted" && row.accepted_at) return t.acceptedAt(moment(row.accepted_at));
  if (row.status === "revoked" && row.revoked_at)
    return t.revokedAt(moment(row.revoked_at), row.revoked_by_name ?? "");
  if (row.status === "replaced") return t.replacedText;
  if (row.status === "expired") return t.expiredAt(moment(row.expires_at));
  return t.expiresAt(moment(row.expires_at));
}

/** The search, status, role and page are in the address (useListParams), and the server filters. */
export function History({
  page,
  list,
  busy,
  onRenew,
  onRevoke,
}: {
  page: Page<InvitationRecord>;
  list: ReturnType<typeof useListParams>;
  busy: boolean;
  onRenew: (row: InvitationRecord) => void;
  onRevoke: (row: InvitationRecord) => void;
}) {
  const [query, setQuery] = useSearchBox(list);
  const role = list.params.get("role") ?? "";
  const shown = page.items;
  // The counts are for the same search and role, over all statuses and pages.
  const any = Object.values(page.counts).reduce((sum, count) => sum + count, 0) > 0;
  const filtered = !!(list.q || list.status || role);

  const badge = (row: InvitationRecord) => (
    <Badge variant={BADGE[row.status]}>{t.status[row.status]}</Badge>
  );

  const actions = (row: InvitationRecord) => (
    <div className="flex flex-wrap gap-2">
      {row.can_renew && (
        <Button
          variant="secondary"
          className="h-10 rounded-full px-4"
          disabled={busy}
          onClick={() => onRenew(row)}
        >
          {t.renew}
        </Button>
      )}
      {row.can_revoke && (
        <Button
          variant="ghost"
          className="h-10 rounded-full px-4 text-destructive"
          disabled={busy}
          onClick={() => onRevoke(row)}
        >
          {t.revoke}
        </Button>
      )}
    </div>
  );

  return (
    <section className="space-y-4">
      <h2 className="text-base font-medium">{t.historyTitle}</h2>

      {(any || filtered) && (
        <div className="flex flex-wrap gap-2">
          <Input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t.search}
            aria-label={t.search}
            className="h-10 rounded-full px-4 sm:max-w-xs"
          />
          <Choice
            aria-label={t.filterStatus}
            value={list.status}
            onValue={(status) => list.set({ status })}
            options={[
              { value: "", label: t.allStatuses },
              ...STATUSES.map((value) => ({ value, label: `${t.status[value]} (${page.counts[value] ?? 0})` })),
            ]}
            className="w-auto rounded-full pl-4"
          />
          <Choice
            aria-label={t.filterRole}
            value={role}
            onValue={(next) => list.set({ role: next })}
            options={[
              { value: "", label: t.allRoles },
              ...ROLES.map((value) => ({ value, label: en.auth.roles[value] })),
            ]}
            className="w-auto rounded-full pl-4"
          />
        </div>
      )}

      {shown.length === 0 && (
        <Empty className="rounded-2xl bg-surface-1 py-12">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <MailPlus />
            </EmptyMedia>
            <EmptyTitle>{filtered ? t.noMatchTitle : t.emptyTitle}</EmptyTitle>
            <EmptyDescription>{filtered ? t.noMatchText : t.emptyText}</EmptyDescription>
          </EmptyHeader>
        </Empty>
      )}

      {shown.length > 0 && (
        <>
          <div className="hidden overflow-hidden rounded-2xl bg-surface-1 px-2 lg:block">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t.columns.person}</TableHead>
                  <TableHead>{t.columns.role}</TableHead>
                  <TableHead>{t.columns.sent}</TableHead>
                  <TableHead>{t.columns.status}</TableHead>
                  <TableHead>{t.columns.action}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {shown.map((row) => (
                  <TableRow key={row.id}>
                    <TableCell className="py-3 whitespace-normal">
                      <p className="font-medium">{row.name ?? t.noName}</p>
                      <p className="break-all text-muted-foreground">{row.email}</p>
                    </TableCell>
                    <TableCell>{en.auth.roles[row.role]}</TableCell>
                    <TableCell className="whitespace-normal">
                      <p>{moment(row.created_at)}</p>
                      <p className="text-muted-foreground">{t.by(row.invited_by_name)}</p>
                    </TableCell>
                    <TableCell className="space-y-1 whitespace-normal">
                      {badge(row)}
                      <p className="text-muted-foreground">{outcome(row)}</p>
                    </TableCell>
                    <TableCell>{actions(row)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>

          <ul className="space-y-3 lg:hidden">
            {shown.map((row) => (
              <li key={row.id} className="space-y-3 rounded-2xl bg-surface-1 p-4 text-sm">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-medium break-words">{row.name ?? t.noName}</p>
                    <p className="break-all text-muted-foreground">{row.email}</p>
                  </div>
                  {badge(row)}
                </div>
                <p className="text-muted-foreground">
                  {en.auth.roles[row.role]} · {moment(row.created_at)} · {t.by(row.invited_by_name)}
                  <br />
                  {outcome(row)}
                </p>
                {actions(row)}
              </li>
            ))}
          </ul>
        </>
      )}
      <ListPager list={list} total={page.total} />
    </section>
  );
}
