"use client";

import Link from "next/link";
import { useState } from "react";
import { Lock } from "lucide-react";
import { resetPassword } from "@/api";
import { Button } from "@/components/ui/button";
import { en } from "@/i18n/en";
import { AuthScreen, ErrorText, Field, Form, SwitchLink } from "./parts";
import { useLinkToken } from "./use-link-token";

const t = en.auth;

export function ResetScreen() {
  const token = useLinkToken();
  const [done, setDone] = useState(false);

  if (done) {
    return (
      <AuthScreen title={t.resetDoneTitle} description={t.resetDoneText}>
        <Button className="h-12 w-full rounded-full" nativeButton={false} render={<Link href="/login" />}>
          {t.loginAction}
        </Button>
      </AuthScreen>
    );
  }

  return (
    <AuthScreen title={t.resetTitle} description={t.resetText}>
      {token === "" ? (
        <ErrorText text={t.resetMissing} />
      ) : (
        <Form
          action={t.resetAction}
          onSubmit={async (data) => {
            await resetPassword(token ?? "", data.password);
            setDone(true);
          }}
        >
          <Field
            label={t.newPassword}
            hint={t.passwordHint}
            name="password"
            icon={Lock}
            type="password"
            minLength={8}
            maxLength={128}
            autoComplete="new-password"
          />
        </Form>
      )}
      <SwitchLink text={t.resetNoLink} href="/forgot-password" action={t.resetNewLink} />
    </AuthScreen>
  );
}
