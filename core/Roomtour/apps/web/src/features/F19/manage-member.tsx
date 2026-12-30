"use client";

import { useId, useState, type FormEvent } from "react";
import { EllipsisVertical, UserCog, UserMinus } from "lucide-react";
import { changeRole, removeMember, type Role, type TeamMember } from "@/api";
import { Choice } from "@/components/choice";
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
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Label } from "@/components/ui/label";
import { Spinner } from "@/components/ui/spinner";
import { ErrorText } from "@/features/auth/parts";
import { errorText } from "@/features/auth/session";
import { en } from "@/i18n/en";
import { PILL } from "./parts";

const t = en.access;
/** In the order of the list. */
const ROLES: Role[] = ["admin", "architect", "executive", "agent"];
const ITEM = "h-10 cursor-pointer gap-3 rounded-full px-3";

/** "Change role" and "Remove" for one person, with their questions. */
export function ManageMember({
  member,
  roles,
  organizationId,
  onDone,
}: {
  member: TeamMember;
  /** The roles that the reader can give. The API checks them again. */
  roles: Role[];
  organizationId: string;
  onDone: (text: string) => void;
}) {
  const roleId = useId();
  const [open, setOpen] = useState<"role" | "remove" | null>(null);
  const [role, setRole] = useState(member.role);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  function show(what: "role" | "remove") {
    setError("");
    setRole(member.role);
    setOpen(what);
  }

  async function run(change: () => Promise<void>, text: string) {
    setBusy(true);
    setError("");
    try {
      await change();
      setOpen(null);
      onDone(text);
    } catch (cause) {
      setError(errorText(cause));
    }
    setBusy(false);
  }

  function saveRole(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    run(() => changeRole(organizationId, member.id, role), t.roleChanged(member.name, en.auth.roles[role]));
  }

  const close = (next: boolean) => !next && !busy && setOpen(null);

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={<Button variant="ghost" className="size-control rounded-full" aria-label={t.manage(member.name)} />}
        >
          <EllipsisVertical />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-48 rounded-2xl p-2 shadow-overlay">
          <DropdownMenuItem
            className={`${ITEM} focus:bg-surface-hover focus:text-foreground not-data-[variant=destructive]:focus:**:text-foreground`}
            onClick={() => show("role")}
          >
            <UserCog />
            {t.changeRole}
          </DropdownMenuItem>
          <DropdownMenuItem variant="destructive" className={ITEM} onClick={() => show("remove")}>
            <UserMinus />
            {t.remove}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <Dialog open={open === "role"} onOpenChange={close}>
        <DialogContent className="rounded-2xl p-6">
          <DialogHeader>
            <DialogTitle>{t.changeRoleTitle(member.name)}</DialogTitle>
            <DialogDescription>{t.changeRoleText}</DialogDescription>
          </DialogHeader>
          <form noValidate onSubmit={saveRole} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor={roleId}>{t.role}</Label>
              <Choice
                id={roleId}
                value={role}
                onValue={(next) => setRole(next as Role)}
                options={ROLES.filter((one) => roles.includes(one)).map((one) => ({ value: one, label: en.auth.roles[one] }))}
              />
            </div>
            <ErrorText text={error} />
            <Button type="submit" disabled={busy} className={`${PILL} w-full`}>
              {busy && <Spinner />}
              {t.save}
            </Button>
          </form>
        </DialogContent>
      </Dialog>

      <AlertDialog open={open === "remove"} onOpenChange={close}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t.removeTitle(member.name)}</AlertDialogTitle>
            <AlertDialogDescription>{t.removeText}</AlertDialogDescription>
          </AlertDialogHeader>
          <ErrorText text={error} />
          <AlertDialogFooter>
            <AlertDialogCancel className={PILL} disabled={busy}>
              {en.auth.cancel}
            </AlertDialogCancel>
            {/* Not AlertDialogAction: the dialog stays open, so an error has a place to show. */}
            <Button
              variant="destructive"
              className={PILL}
              disabled={busy}
              onClick={() => run(() => removeMember(organizationId, member.id), t.removed(member.name))}
            >
              {busy && <Spinner />}
              {t.remove}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
