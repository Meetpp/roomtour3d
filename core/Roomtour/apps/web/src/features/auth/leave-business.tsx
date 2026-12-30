"use client";

import { useState } from "react";
import { LogOut } from "lucide-react";
import { leaveBusiness, type Me, type Organization } from "@/api";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { en } from "@/i18n/en";
import { ErrorText, Section } from "./parts";
import { askMe, errorText, landingPath } from "./session";

const t = en.auth.leave;
const PILL = "h-control rounded-full px-5";

/** For everybody but the owner: each business has exactly one, so the API refuses it. */
export function LeaveBusiness({ me }: { me: Me }) {
  const [leaving, setLeaving] = useState<Organization | null>(null);
  const [left, setLeft] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  if (me.role === "owner" || me.organizations.length === 0) return null;

  async function leave({ id }: Organization) {
    setBusy(true);
    setError("");
    try {
      await leaveBusiness(id);
      setLeft(true);
    } catch (cause) {
      setError(errorText(cause));
    }
    setBusy(false);
  }

  /** A full load: the menu gets the new role, and no page of the old business stays in memory. */
  async function goOn() {
    setBusy(true);
    window.location.replace(await askMe().then(landingPath, () => "/"));
  }

  return (
    <Section icon={LogOut} title={t.title} text={t.text}>
      <ul className="space-y-3">
        {me.organizations.map((business) => (
          <li key={business.id} className="flex flex-wrap items-center justify-between gap-3">
            <span className="min-w-0 text-sm break-words">{business.name}</span>
            <Button variant="outline" className={PILL} aria-label={t.label(business.name)} onClick={() => setLeaving(business)}>
              {t.action}
            </Button>
          </li>
        ))}
      </ul>
      <AlertDialog
        open={leaving !== null}
        onOpenChange={(open) => {
          if (open || busy) return;
          if (left) return void goOn();
          setLeaving(null);
          setError("");
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{left ? t.done(leaving?.name ?? "") : `${t.label(leaving?.name ?? "")}?`}</AlertDialogTitle>
            <AlertDialogDescription>{left ? t.after : t.confirm}</AlertDialogDescription>
          </AlertDialogHeader>
          <ErrorText text={error} />
          <AlertDialogFooter>
            {!left && <AlertDialogCancel className={PILL} disabled={busy}>{en.auth.cancel}</AlertDialogCancel>}
            {/* Not AlertDialogAction: the dialog stays open for an error, and for the result. */}
            <Button
              variant={left ? "default" : "destructive"}
              className={PILL}
              disabled={busy}
              onClick={() => (left ? goOn() : leaving && leave(leaving))}
            >
              {busy && <Spinner />}
              {left ? t.next : t.action}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Section>
  );
}
