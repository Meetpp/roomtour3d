"use client";

import { useState } from "react";
import { Mail, MailCheck } from "lucide-react";
import { forgotPassword } from "@/api";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { en } from "@/i18n/en";
import { AuthScreen, Field, Form, SupportContact, SwitchLink } from "./parts";

const t = en.auth;

export function ForgotScreen() {
  const [sentTo, setSentTo] = useState("");

  return (
    <AuthScreen title={t.forgotTitle} description={t.forgotText}>
      {sentTo && (
        <Alert role="status">
          <MailCheck />
          <AlertDescription>{t.forgotSent(sentTo)}</AlertDescription>
        </Alert>
      )}
      <Form
        action={sentTo ? t.forgotAgain : t.forgotAction}
        onSubmit={async (data) => {
          setSentTo("");
          await forgotPassword(data.email);
          setSentTo(data.email);
        }}
      >
        <Field label={t.email} name="email" type="email" autoComplete="email" maxLength={254} icon={Mail} placeholder={t.emailExample} />
      </Form>
      {sentTo && (
        <p className="text-sm text-muted-foreground">
          {t.forgotNoEmail} <SupportContact />
        </p>
      )}
      <SwitchLink text={t.remembered} href="/login" action={t.loginAction} />
    </AuthScreen>
  );
}
