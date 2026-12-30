"use client";

import { XIcon } from "lucide-react";
import { useState, type ReactNode } from "react";
import { ApiError, login, sendLoginCode, type Me } from "@/api";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { en } from "@/i18n/en";
import { CodeField, Form } from "./parts";

const t = en.auth;

type Step = { done: (me: Me) => void; stop: (cause: ApiError) => void };

/**
 * Sign in with a password. Every form that does it uses this, never `login` alone: for a person
 * with two-step sign-in, the password is only the first step. Then `codeDialog` asks for the code,
 * and `signIn` waits for it. Put `codeDialog` beside the form, not in it.
 */
export function useSignIn(): { signIn: (email: string, password: string) => Promise<Me>; codeDialog: ReactNode } {
  const [step, setStep] = useState<Step | null>(null);

  async function signIn(email: string, password: string): Promise<Me> {
    const answer = await login(email, password);
    if (!("status" in answer)) return answer;
    return new Promise<Me>((done, stop) => setStep({ done, stop }));
  }

  const codeDialog = (
    <Dialog
      open={step !== null}
      // A tap beside the window must not throw the code away.
      disablePointerDismissal
      onOpenChange={(open) => {
        if (open) return;
        // The form still has the password, so one click sends a new code.
        step?.stop(new ApiError(0, t.codeStopped));
        setStep(null);
      }}
    >
      <DialogContent
        showCloseButton={false}
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-2xl p-6 sm:max-w-md"
      >
        {/* The built-in close button is too small for a thumb. */}
        <DialogClose
          aria-label={t.codeClose}
          render={<Button variant="ghost" size="icon" className="absolute top-2 right-2 size-control" />}
        >
          <XIcon />
        </DialogClose>
        <DialogHeader className="pr-10">
          <DialogTitle>{t.codeTitle}</DialogTitle>
          <DialogDescription>{t.codeText}</DialogDescription>
        </DialogHeader>
        <Form
          action={t.codeAction}
          onSubmit={async ({ code }) => {
            const me = await sendLoginCode(code);
            step?.done(me);
            setStep(null);
          }}
        >
          <CodeField />
        </Form>
        <p className="text-sm text-muted-foreground">{t.codeHelp}</p>
      </DialogContent>
    </Dialog>
  );

  return { signIn, codeDialog };
}
