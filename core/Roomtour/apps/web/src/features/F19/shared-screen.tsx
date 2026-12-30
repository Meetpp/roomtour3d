"use client";

import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { ApiError, confirmEmailCode, keepLink, openShared, sendEmailCode, wasSignedIn, type SharedHome } from "@/api";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { CodeField, Form, Panel } from "@/features/auth/parts";
import { askMe, errorText } from "@/features/auth/session";
import { VisitTracker } from "@/features/F13/visit-tracker";
import { InterestBar } from "@/features/F20/interest-bar";
import { AccountForm, AccountPanel } from "@/features/F11/account-form";
import { HomeIn3d, LoadingIn3d, SAMPLE_HOME } from "@/features/F11/home-in-3d";
import { SharedHomeView } from "@/features/F11/shared-home";
import { useSaveVisitsAnswer } from "@/features/F23/visits-answer";
import { en } from "@/i18n/en";
import { LoadError, Page, PILL } from "./parts";

const t = en.access;

type State =
  | { kind: "loading" }
  | { kind: "open"; home: SharedHome }
  | { kind: "refused"; status: number; message: string; isSignedIn: boolean };

async function openLink(key: string): Promise<State> {
  try {
    return { kind: "open", home: await openShared(key) };
  } catch (cause) {
    const status = cause instanceof ApiError ? cause.status : 0;
    // Only this answer is the same for a visitor and for a person with the wrong account.
    const isSignedIn = status === 403 && (await askMe().then(() => true, () => false));
    return { kind: "refused", status, message: errorText(cause), isSignedIn };
  }
}

/** The account keeps this link for the page "Compare" (F12). Without an answer, the home still shows. */
const keepInAccount = (key: string) => void (wasSignedIn() && keepLink(key).catch(() => {}));

/** What a buyer sees. No menu of the team, and no account needed for "Anyone with the link". */
export function SharedScreen() {
  const { key } = useParams<{ key: string }>();
  const [state, setState] = useState<State>({ kind: "loading" });
  useSaveVisitsAnswer();

  useEffect(() => {
    let here = true;
    openLink(key).then((next) => {
      if (!here) return;
      setState(next);
      if (next.kind === "open") keepInAccount(key);
    });
    return () => {
      here = false;
    };
  }, [key]);

  // The home of an individual has no sales team, so nobody would see a visit or a request.
  const forSale = state.kind === "open" && state.home.organization_name ? state.home : null;
  const reload = async () => {
    const next = await openLink(key);
    setState(next);
    if (next.kind === "open") keepInAccount(key);
  };
  const body = <Body link={key} state={state} reload={reload} />;

  return (
    <>
      <header className="flex h-topbar shrink-0 items-center px-4 text-sm text-muted-foreground sm:px-6">
        Room Tour 3D
      </header>
      <main className="flex flex-1 flex-col">
        {forSale ? <VisitTracker link={key}>{body}</VisitTracker> : body}
      </main>
      {forSale && <InterestBar home={{ link: key, name: forSale.name }} />}
    </>
  );
}

export function SharedLoading() {
  return (
    <div className="mx-auto w-full max-w-content space-y-6 px-4 pt-2 pb-10 sm:px-6">
      <div className="space-y-2">
        <Skeleton className="h-7 w-48 rounded-lg" />
        <Skeleton className="h-5 w-32 rounded-lg" />
      </div>
      <LoadingIn3d />
    </div>
  );
}

function Body({ link, state, reload }: { link: string; state: State; reload: () => Promise<void> }) {
  if (state.kind === "loading") return <SharedLoading />;

  if (state.kind === "open") return <SharedHomeView link={link} shared={state.home} onSignIn={() => keepInAccount(link)} />;

  const { status, message } = state;
  if (status === 401) {
    return (
      <Panel title={message} description={t.sharedSignInText}>
        <AccountPanel onDone={reload} />
      </Panel>
    );
  }
  if (status === 409) {
    return (
      <Panel title={message} description={t.sharedConfirmText}>
        <ConfirmEmail reload={reload} />
        <OtherAccount isSignedIn reload={reload} />
      </Panel>
    );
  }
  if (status === 403) {
    return (
      <Panel title={message} description={t.sharedRefusedText}>
        <OtherAccount isSignedIn={state.isSignedIn} reload={reload} />
      </Panel>
    );
  }
  if (status === 404) return <WrongLink message={message} />;
  return (
    <Page title="Room Tour 3D">
      <LoadError text={message} retry={reload} />
    </Page>
  );
}

/** The sample home opens only on request. So nobody thinks that it is the home of the link. */
function WrongLink({ message }: { message: string }) {
  const [sample, setSample] = useState(false);
  if (sample) {
    return (
      <Page title={t.sharedSampleHome} titleAs="p" text={t.sharedSampleText}>
        <HomeIn3d home={SAMPLE_HOME} sample />
      </Page>
    );
  }
  return (
    <Panel title={message} description={t.sharedWrongText}>
      <Button className={PILL} onClick={() => setSample(true)}>
        {t.sharedSeeSample}
      </Button>
    </Panel>
  );
}

/** Anybody can type an address at the sign-up. The code shows that this person reads its mail. */
function ConfirmEmail({ reload }: { reload: () => Promise<void> }) {
  const [codeSent, setCodeSent] = useState(false);
  if (!codeSent) {
    return (
      <Form
        action={t.sharedSendCode}
        onSubmit={async () => {
          await sendEmailCode();
          setCodeSent(true);
        }}
      />
    );
  }
  return (
    <>
      <Form
        // A new form, so nothing of the first step stays.
        key="code"
        action={t.sharedConfirmAction}
        onSubmit={async ({ code }) => {
          await confirmEmailCode(code);
          await reload();
        }}
      >
        <CodeField />
      </Form>
      <p className="text-sm text-muted-foreground">{t.sharedCodeHelp}</p>
      <Button variant="ghost" className={PILL} onClick={() => setCodeSent(false)}>
        {t.sharedNewCode}
      </Button>
    </>
  );
}

/** For a person of the team, or a person of the list, who is not signed in or has a second account. */
function OtherAccount({ isSignedIn, reload }: { isSignedIn: boolean; reload: () => Promise<void> }) {
  const [asking, setAsking] = useState(false);
  if (asking) return <AccountForm isNew={false} onDone={reload} />;
  return (
    <Button variant="secondary" className={PILL} onClick={() => setAsking(true)}>
      {isSignedIn ? t.otherAccount : en.auth.loginAction}
    </Button>
  );
}
