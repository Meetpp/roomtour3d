"use client";

import { useRouter } from "next/navigation";
import { Lock, Mail, TriangleAlert, User } from "lucide-react";
import { useEffect, useState } from "react";
import {
  acceptInvitation,
  ApiError,
  getInvitation,
  joinBusiness,
  logout,
  type InvitationInfo,
  type Me,
} from "@/api";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { leftBehind } from "@/features/F22/left-behind";
import { PolicyCheckbox } from "@/features/F23/policy-checkbox";
import { en } from "@/i18n/en";
import { t as message } from "@/messages";
import { AuthScreen, dayOf, ErrorText, Field, Form, SwitchLink } from "./parts";
import { askMe, errorText, landingPath } from "./session";
import { useSignIn } from "./sign-in";
import { useLinkToken } from "./use-link-token";

const t = en.auth;

export function InviteScreen() {
  const token = useLinkToken();
  const [invite, setInvite] = useState<InvitationInfo | null>(null);
  const [me, setMe] = useState<Me | null>(null);
  const [error, setError] = useState("");
  const [askAgain, setAskAgain] = useState(false);

  useEffect(() => {
    setInvite(null);
    setError("");
    setAskAgain(false);
    if (token === null) return;
    if (!token) {
      setError(t.inviteMissing);
      setAskAgain(true);
      return;
    }
    // Both first, or the form changes under the hands of the person.
    Promise.all([getInvitation(token), askMe().catch(() => null)]).then(
      ([info, person]) => {
        setMe(person);
        setInvite(info);
      },
      (cause) => {
        setError(errorText(cause));
        // Not for a server that does not answer: a new link would not help.
        setAskAgain(cause instanceof ApiError && (cause.status === 404 || cause.status === 410));
      },
    );
  }, [token]);

  if (!token || !invite) {
    return (
      <AuthScreen
        title={t.inviteErrorTitle}
        description={askAgain ? t.inviteAskAgain : error ? undefined : t.loading}
      >
        {error && (
          <>
            <ErrorText text={error} />
            <SwitchLink text={t.haveAccount} href="/login" action={t.loginAction} />
          </>
        )}
      </AuthScreen>
    );
  }

  return (
    <AuthScreen
      title={t.inviteTitle(invite.organization_name)}
      description={`${t.inviteRole(t.roles[invite.role])} ${t.inviteBy(invite.invited_by_name, dayOf(invite.expires_at))}`}
    >
      {me && invite.email && me.email !== invite.email ? (
        <OtherAccount now={me.email} invited={invite.email} onSignedOut={() => setMe(null)} />
      ) : me ? (
        <JoinSignedIn token={token} me={me} />
      ) : invite.has_account && invite.email ? (
        <SignInAndJoin token={token} email={invite.email} onWarning={setMe} />
      ) : (
        <NewAccount token={token} invite={invite} />
      )}
    </AuthScreen>
  );
}

function OtherAccount({ now, invited, onSignedOut }: { now: string; invited: string; onSignedOut: () => void }) {
  const [error, setError] = useState("");
  return (
    <>
      <p className="text-sm break-words">{t.inviteOther(now, invited)}</p>
      <ErrorText text={error} />
      <Button
        className="h-12 w-full rounded-full"
        onClick={() => logout().then(onSignedOut, (cause) => setError(errorText(cause)))}
      >
        {t.signOut}
      </Button>
    </>
  );
}

function JoinSignedIn({ token, me }: { token: string; me: Me }) {
  const router = useRouter();
  const [warning, setWarning] = useState("");
  useEffect(() => {
    let here = true;
    leftBehind(me).then((text) => here && setWarning(text));
    return () => {
      here = false;
    };
  }, [me]);
  return (
    <Form
      action={t.inviteAction}
      onSubmit={async () => {
        // A fast click must not skip the warning.
        const text = warning ? "" : await leftBehind(me);
        if (text) return setWarning(text);
        router.push(landingPath(await joinBusiness(token)));
      }}
    >
      <p className="text-sm break-words">{t.inviteJoinAs(me.email)}</p>
      {warning && (
        <Alert>
          <TriangleAlert className="text-warning" />
          <AlertTitle>{message("billing.leave.title")}</AlertTitle>
          <AlertDescription>{warning}</AlertDescription>
        </Alert>
      )}
    </Form>
  );
}

/** The sign-in is here and not on /login, so the secret of the link never goes in an address. */
function SignInAndJoin({ token, email, onWarning }: { token: string; email: string; onWarning: (me: Me) => void }) {
  const router = useRouter();
  const { signIn, codeDialog } = useSignIn();
  return (
    <>
      <p className="text-sm text-muted-foreground">{t.inviteSignIn}</p>
      <Form
        action={t.inviteAction}
        onSubmit={async (data) => {
          const me = await signIn(email, data.password);
          // Then the page shows the warning and a button to join.
          if (await leftBehind(me)) return onWarning(me);
          router.push(landingPath(await joinBusiness(token)));
        }}
      >
        <Field label={t.email} name="email" icon={Mail} type="email" autoComplete="username" value={email} readOnly />
        <Field label={t.password} name="password" icon={Lock} type="password" autoComplete="current-password" />
      </Form>
      {codeDialog}
      <SwitchLink text={t.forgotQuestion} href="/forgot-password" action={t.forgotLink} />
    </>
  );
}

function NewAccount({ token, invite }: { token: string; invite: InvitationInfo }) {
  const router = useRouter();
  const [unaccepted, setUnaccepted] = useState(true);
  return (
    <Form
      action={t.inviteAction}
      blocked={unaccepted}
      onSubmit={async (data) => {
        const me = await acceptInvitation(token, {
          name: data.name,
          email: data.email,
          password: data.password,
          policy_version: data.policy_version,
        });
        router.push(landingPath(me));
      }}
    >
      <Field
        label={t.name}
        name="name"
        icon={User}
        maxLength={100}
        autoComplete="name"
        defaultValue={invite.name ?? undefined}
      />
      <Field
        label={t.email}
        name="email"
        icon={Mail}
        type="email"
        autoComplete="email"
        defaultValue={invite.email ?? undefined}
        readOnly={invite.email !== null}
        hint={invite.email ? t.inviteEmailHint : undefined}
      />
      <Field
        label={t.password}
        hint={t.passwordHint}
        name="password"
        icon={Lock}
        type="password"
        minLength={8}
        maxLength={128}
        autoComplete="new-password"
      />
      <PolicyCheckbox onBlocked={setUnaccepted} />
    </Form>
  );
}
