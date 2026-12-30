"use client";

import { useRouter } from "next/navigation";
import { Lock, LogOut, Mail } from "lucide-react";
import { useState, useSyncExternalStore } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { en } from "@/i18n/en";
import { AuthScreen, Field, Form, SwitchLink } from "./parts";
import { pathAfterSignIn, useSkipWhenSignedIn } from "./session";
import { useSignIn } from "./sign-in";

const t = en.auth;

const never = () => () => {};
const sessionEnded = () => new URLSearchParams(window.location.search).has("ended");

export function LoginScreen() {
  const router = useRouter();
  const ended = useSyncExternalStore(never, sessionEnded, () => false);
  const [done, setDone] = useState(false);
  const { signIn, codeDialog } = useSignIn();
  useSkipWhenSignedIn();

  return (
    <AuthScreen title={t.loginTitle} description={t.loginText} done={done}>
      {ended && (
        <Alert role="status">
          <LogOut />
          <AlertDescription>{t.sessionEnded}</AlertDescription>
        </Alert>
      )}
      <Form
        action={t.loginAction}
        onSubmit={async (data) => {
          const me = await signIn(data.email, data.password);
          setDone(true);
          router.push(pathAfterSignIn(me));
        }}
      >
        <Field label={t.email} name="email" type="email" autoComplete="email" icon={Mail} placeholder={t.emailExample} />
        <Field label={t.password} name="password" type="password" autoComplete="current-password" icon={Lock} />
      </Form>
      {codeDialog}
      <SwitchLink text={t.forgotQuestion} href="/forgot-password" action={t.forgotLink} />
      <SwitchLink text={t.noAccount} href="/signup" action={t.createAccount} />
    </AuthScreen>
  );
}
