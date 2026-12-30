"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Check, CircleX, Hourglass, LogOut, RefreshCw, Upload } from "lucide-react";
import { getRefusedBusiness, sendBusinessAgain, type Business } from "@/api";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { en } from "@/i18n/en";
import { cn } from "@/lib/utils";
import { BusinessFields, businessOf } from "./business-fields";
import { ErrorText, Form, SupportContact, Waiting } from "./parts";
import { errorText, landingPath, useMe } from "./session";

const t = en.auth;
const CHECK_EVERY = 30_000;

export function PendingScreen() {
  const router = useRouter();
  const { me, error, reload, signOut } = useMe();
  const status = me?.organization?.status;

  useEffect(() => {
    if (me && (!status || status === "approved")) router.replace(landingPath(me));
  }, [me, status, router]);

  // The approval opens the app by itself. A hidden tab asks nothing.
  useEffect(() => {
    if (status !== "pending") return;
    const timer = setInterval(() => document.visibilityState === "visible" && reload(), CHECK_EVERY);
    return () => clearInterval(timer);
  }, [status, reload]);

  if (!me?.organization) return <Waiting error={error} retry={reload} />;
  const { name, reason } = me.organization;
  const rejected = status === "rejected";

  return (
    <div className="mx-auto flex w-full max-w-xl flex-1 flex-col justify-center-safe gap-6 px-4 py-8 sm:px-6">
      <header className="flex animate-[var(--animate-rise)] flex-col items-center gap-4 text-center">
        <span
          className={cn(
            "grid size-16 place-items-center rounded-full",
            rejected ? "bg-destructive/15 text-destructive" : "bg-warning/15 text-warning"
          )}
        >
          {rejected ? <CircleX aria-hidden className="size-7" /> : <Hourglass aria-hidden className="size-7" />}
        </span>
        <div className="max-w-md min-w-0 space-y-2">
          <h1 className="text-3xl font-medium tracking-tight">{rejected ? t.rejectedTitle : t.pendingTitle}</h1>
          <p className="break-words text-muted-foreground">{(rejected ? t.rejectedText : t.pendingText)(name)}</p>
        </div>
      </header>

      <div className="panel space-y-4 p-4 sm:p-6">
        {rejected ? (
          <>
            {reason && (
              <Alert>
                <AlertTitle>{t.reason}</AlertTitle>
                <AlertDescription className="break-words whitespace-pre-line">{reason}</AlertDescription>
              </Alert>
            )}
            <SendAgain onSent={reload} />
          </>
        ) : (
          <>
            <Steps />
            <p className="border-t border-border pt-4 text-sm text-muted-foreground">{t.pendingAuto}</p>
          </>
        )}
        <ErrorText text={error} />
      </div>

      <div className="flex flex-wrap justify-center gap-2">
        {!rejected && (
          <Button className="h-10 rounded-full px-5" onClick={reload}>
            <RefreshCw aria-hidden />
            {t.checkAgain}
          </Button>
        )}
        <Button variant="outline" className="h-10 rounded-full px-5" onClick={signOut}>
          <LogOut aria-hidden />
          {t.signOut}
        </Button>
      </div>
      <p className="text-center text-sm text-muted-foreground empty:hidden">
        <SupportContact />
      </p>
    </div>
  );
}

/** Where the business is now: what is done, what runs, what comes next. The words say it too. */
function Steps() {
  const steps = [
    { ...t.pendingSteps.account, icon: Check, tone: "bg-success/15 text-success" },
    { ...t.pendingSteps.review, icon: Hourglass, tone: "bg-warning/15 text-warning" },
    { ...t.pendingSteps.start, icon: Upload, tone: "bg-surface-2 text-muted-foreground" },
  ];
  return (
    <ol>
      {steps.map(({ title, state, text, icon: Icon, tone }, index) => (
        <li key={title} aria-current={index === 1 ? "step" : undefined} className="relative flex gap-4 pb-6 last:pb-0">
          {index < steps.length - 1 && (
            <span aria-hidden className="absolute top-10 bottom-0 left-5 w-px bg-border" />
          )}
          <span className={cn("grid size-control shrink-0 place-items-center rounded-full", tone)}>
            <Icon aria-hidden className="size-4" />
          </span>
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-medium">{title}</p>
              <Badge className={tone}>{state}</Badge>
            </div>
            <p className="text-sm text-muted-foreground">{text}</p>
          </div>
        </li>
      ))}
    </ol>
  );
}

/** The form of the sign-up with the old answers. After it, the business waits again. */
function SendAgain({ onSent }: { onSent: () => Promise<void> }) {
  const [business, setBusiness] = useState<Business | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    getRefusedBusiness().then(setBusiness, (cause) => setError(errorText(cause)));
  }, []);

  if (error) return <ErrorText text={error} />;
  if (!business) return <Skeleton aria-label={t.loading} className="h-96 w-full rounded-2xl" />;
  return (
    <Form
      action={t.sendAgain}
      onSubmit={async (data) => {
        await sendBusinessAgain(businessOf(data));
        await onSent();
      }}
    >
      <BusinessFields business={business} />
    </Form>
  );
}
