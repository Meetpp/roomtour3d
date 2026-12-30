"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { RefreshCw, UserRoundPlus } from "lucide-react";
import {
  getInvitationPage,
  renewInvitation,
  revokeInvitation,
  type Invitation,
  type InvitationRecord,
  type Page,
} from "@/api";
import { useListParams } from "@/hooks/use-list-params";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { IconHeading } from "@/components/icon-heading";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { ErrorText, Panel, Waiting } from "@/features/auth/parts";
import { errorText, useMe } from "@/features/auth/session";
import { en } from "@/i18n/en";
import { History } from "./history";
import { InviteForm } from "./invite-form";
import { LinkBox } from "./link-box";
import { invitableRoles } from "./rules";

const t = en.invitations;

type Change = { kind: "renew" | "revoke"; row: InvitationRecord };

export function InvitationsScreen() {
  const { me, error, reload } = useMe();
  const list = useListParams();
  const role = list.params.get("role") ?? "";
  const query = useMemo(() => ({ ...list.query, role }), [list.query, role]);
  const [rows, setRows] = useState<Page<InvitationRecord> | null>(null);
  const toPage = useRef(list.toPage);
  useEffect(() => {
    toPage.current = list.toPage;
  });
  const [problem, setProblem] = useState("");
  const [link, setLink] = useState<{
    name: string;
    url: string;
    expiresAt: string;
    emailSent: boolean;
  } | null>(null);
  const [asking, setAsking] = useState<Change | null>(null);
  const [busy, setBusy] = useState(false);
  const roles = invitableRoles(me);
  const allowed = roles.length > 0;

  const load = useCallback(async () => {
    setProblem("");
    try {
      const page = await getInvitationPage(query);
      const last = Math.max(1, Math.ceil(page.total / page.size));
      // The last row of the last page was revoked away by a filter: show the page before.
      if (page.items.length === 0 && query.page > last) toPage.current(last);
      else setRows(page);
    } catch (cause) {
      setProblem(errorText(cause));
    }
  }, [query]);

  useEffect(() => {
    if (allowed) load();
  }, [allowed, load]);

  if (!me) return <Waiting error={error} retry={reload} />;
  if (!allowed) return <Panel title={t.title} description={t.notAllowed} />;

  async function showLink(invitation: Invitation, name: string) {
    // After "#", because the browser never sends that part to a server.
    setLink({
      name,
      url: `${window.location.origin}/invite#token=${invitation.token}`,
      expiresAt: invitation.expires_at,
      emailSent: invitation.email_sent,
    });
    await load();
  }

  async function change({ kind, row }: Change) {
    setAsking(null);
    setBusy(true);
    setLink(null);
    try {
      if (kind === "renew") {
        await showLink(await renewInvitation(row.id), row.name ?? t.noName);
      } else {
        await revokeInvitation(row.id);
        await load();
      }
    } catch (cause) {
      await load();
      setProblem(errorText(cause));
    }
    setBusy(false);
  }

  return (
    <div className="mx-auto w-full max-w-content shrink-0 space-y-6 px-6 pt-2 pb-10">
      <IconHeading
        icon={UserRoundPlus}
        title={t.title}
        text={t.text(me.organization?.name ?? "")}
        action={
          <Button variant="outline" className="h-control rounded-full px-4" onClick={load}>
            <RefreshCw />
            {t.refresh}
          </Button>
        }
      />

      <InviteForm roles={roles} onCreated={showLink} />
      {link && (
        <LinkBox
          key={link.url}
          name={link.name}
          link={link.url}
          business={me.organization?.name ?? "Room Tour 3D"}
          expiresAt={link.expiresAt}
          emailSent={link.emailSent}
          onClose={() => setLink(null)}
        />
      )}
      <ErrorText text={problem || error} />

      {!rows && !problem && (
        <div className="space-y-2" aria-label={en.auth.loading}>
          {[0, 1, 2].map((row) => (
            <Skeleton key={row} className="h-14 w-full rounded-2xl" />
          ))}
        </div>
      )}
      {rows && (
        <History
          page={rows}
          list={list}
          busy={busy}
          onRenew={(row) =>
            // Only a pending link stops working, so only that needs a question.
            row.status === "pending"
              ? setAsking({ kind: "renew", row })
              : change({ kind: "renew", row })
          }
          onRevoke={(row) => setAsking({ kind: "revoke", row })}
        />
      )}

      <AlertDialog open={asking !== null} onOpenChange={(open) => !open && setAsking(null)}>
        <AlertDialogContent>
          {asking && (
            <>
              <AlertDialogHeader>
                <AlertDialogTitle>
                  {t.confirm[asking.kind].title(asking.row.name ?? t.noName)}
                </AlertDialogTitle>
                <AlertDialogDescription>{t.confirm[asking.kind].text}</AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel className="rounded-full">{t.cancel}</AlertDialogCancel>
                <AlertDialogAction
                  variant={asking.kind === "revoke" ? "destructive" : "secondary"}
                  className="rounded-full"
                  onClick={() => change(asking)}
                >
                  {t[asking.kind]}
                </AlertDialogAction>
              </AlertDialogFooter>
            </>
          )}
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
