"use client";

import { useState } from "react";
import { MailCheck } from "lucide-react";
import { signup } from "@/api";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, Form } from "@/features/auth/parts";
import { useSignIn } from "@/features/auth/sign-in";
import { PolicyCheckbox } from "@/features/F23/policy-checkbox";
import { en } from "@/i18n/en";

const t = en.shared;

/** Sign in or create an account, on the page where the visitor is. Then the page continues with `onDone`. */
export function AccountForm({ isNew, onChangeKind, onDone }: {
  isNew: boolean;
  /** Without it, the visitor can only sign in. */
  onChangeKind?: (isNew: boolean) => void;
  onDone: () => void | Promise<void>;
}) {
  const { signIn, codeDialog } = useSignIn();
  // The address of a new account that waits for the link in our email.
  const [sentTo, setSentTo] = useState("");
  const [unaccepted, setUnaccepted] = useState(true);
  return (
    <>
      {sentTo && !isNew && (
        <Alert role="status">
          <MailCheck />
          <AlertDescription className="wrap-anywhere">{t.checkEmail(sentTo)}</AlertDescription>
        </Alert>
      )}
      <Form
        // A new form for each kind, so an old error does not stay.
        key={String(isNew)}
        blocked={isNew && unaccepted}
        action={isNew ? en.auth.signupAction : en.auth.loginAction}
        onSubmit={async ({ name, email, password, policy_version }) => {
          if (isNew) {
            const me = await signup({ account_type: "individual", name, email, password, policy_version });
            if (!me) {
              setSentTo(email);
              onChangeKind?.(false);
              return;
            }
          } else await signIn(email, password);
          await onDone();
        }}
      >
        {isNew && <Field label={en.auth.name} name="name" maxLength={100} autoComplete="name" />}
        <Field label={en.auth.email} name="email" type="email" autoComplete="email" />
        {isNew ? (
          <Field
            label={en.auth.password}
            hint={en.auth.passwordHint}
            name="password"
            type="password"
            minLength={8}
            maxLength={128}
            autoComplete="new-password"
          />
        ) : (
          <Field label={en.auth.password} name="password" type="password" autoComplete="current-password" />
        )}
        {isNew && <PolicyCheckbox onBlocked={setUnaccepted} />}
      </Form>
      {codeDialog}
      {onChangeKind && (
        <p className="flex flex-wrap items-center justify-center gap-x-1 text-sm text-muted-foreground">
          {isNew ? t.haveAccount : t.noAccount}
          <Button variant="link" className="h-10 rounded-full px-1 text-accent" onClick={() => onChangeKind(!isNew)}>
            {isNew ? t.signInHere : t.createOne}
          </Button>
        </p>
      )}
    </>
  );
}

/** The same form, which remembers if the visitor is new. */
export function AccountPanel({ onDone }: { onDone: () => void | Promise<void> }) {
  const [isNew, setIsNew] = useState(false);
  return <AccountForm isNew={isNew} onChangeKind={setIsNew} onDone={onDone} />;
}
