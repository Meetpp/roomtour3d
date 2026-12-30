"use client";

import { useRouter } from "next/navigation";
import { Lock } from "lucide-react";
import { confirmEmail } from "@/api";
import { en } from "@/i18n/en";
import { AuthScreen, ErrorText, Field, Form, SwitchLink } from "./parts";
import { landingPath } from "./session";
import { useLinkToken } from "./use-link-token";

const t = en.auth;

/** The link in the email of a new account. The API needs the password too: see confirm_email. */
export function ConfirmScreen() {
  const router = useRouter();
  const token = useLinkToken();

  return (
    <AuthScreen title={t.confirmTitle} description={t.confirmText}>
      {token === "" ? (
        <ErrorText text={t.confirmMissing} />
      ) : (
        <Form
          action={t.confirmAction}
          onSubmit={async (data) => router.push(landingPath(await confirmEmail(token ?? "", data.password)))}
        >
          <Field label={t.password} name="password" type="password" autoComplete="current-password" icon={Lock} />
        </Form>
      )}
      <SwitchLink text={t.confirmNoLink} href="/signup" action={t.signupAgain} />
    </AuthScreen>
  );
}
