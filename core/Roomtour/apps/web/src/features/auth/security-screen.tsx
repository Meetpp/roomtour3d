"use client";

import { useCallback, useEffect, useState } from "react";
import { KeyRound } from "lucide-react";
import { IconHeading } from "@/components/icon-heading";
import { getTwoFactor, setTwoFactor } from "@/api";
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
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { en } from "@/i18n/en";
import { ErrorText, Section, Waiting } from "./parts";
import { errorText, useMe } from "./session";

const t = en.auth.twoFactor;

/** The switch of the Room Tour 3D admin: two-step sign-in for every account. */
export function SecurityScreen() {
  const { me, error: meError, reload } = useMe();
  const [on, setOn] = useState<boolean | null>(null);
  const [error, setError] = useState("");
  // The value that the admin asked for. It stays while the dialog closes, so its text stays too.
  const [next, setNext] = useState(false);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState("");

  const load = useCallback(async () => {
    setError("");
    try {
      setOn((await getTwoFactor()).on);
    } catch (cause) {
      setError(errorText(cause));
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  if (!me || on === null) {
    return <Waiting error={meError || error} retry={() => (me ? load() : reload())} />;
  }

  async function change() {
    setAsking(false);
    setBusy(true);
    setError("");
    try {
      await setTwoFactor(next);
      setOn(next);
      setDone(next ? t.nowOn : t.nowOff);
    } catch (cause) {
      setError(errorText(cause));
    }
    setBusy(false);
  }

  return (
    <div className="mx-auto w-full max-w-content shrink-0 space-y-6 px-6 pt-2 pb-10">
      <IconHeading icon={KeyRound} title={t.pageTitle} text={t.pageText} />
      <div className="max-w-xl">
        <Section title={t.title} text={on ? t.isOn : t.isOff} done={done}>
          <Label className="flex min-h-control cursor-pointer items-center justify-between gap-4">
            <span className="min-w-0">{t.switch}</span>
            {/* It moves only after the admin confirms in the dialog. */}
            <Switch
              checked={on}
              disabled={busy}
              onCheckedChange={(value) => {
                setDone("");
                setError("");
                setNext(value);
                setAsking(true);
              }}
            />
          </Label>
          <ErrorText text={error} />
        </Section>
      </div>

      <AlertDialog open={asking} onOpenChange={setAsking}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{next ? t.askOnTitle : t.askOffTitle}</AlertDialogTitle>
            <AlertDialogDescription>{next ? t.askOnText : t.askOffText}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="rounded-full">{t.cancel}</AlertDialogCancel>
            <AlertDialogAction className="rounded-full" onClick={change}>
              {next ? t.turnOn : t.turnOff}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
