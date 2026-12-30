"use client";

import { useState } from "react";
import { ApiError, getMe } from "@/api";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { errorText } from "@/features/auth/session";
import { en } from "@/i18n/en";
import { AccountForm } from "./account-form";

const t = en.shared;

/**
 * Looking is free. Before a save or a download, a visitor signs in, and then the same
 * action continues. The page behind the window stays as it is.
 */
export function useSignInFirst() {
  const [answer, setAnswer] = useState<((signedIn: boolean) => void) | null>(null);

  /** It opens the sign-in window and waits. False: the visitor closed the window. */
  const askToSignIn = () => new Promise<boolean>((resolve) => setAnswer(() => resolve));

  /** The same, but only if necessary. It throws when the server cannot say who this is. */
  async function signedIn(): Promise<boolean> {
    try {
      await getMe();
      return true;
    } catch (cause) {
      if (!(cause instanceof ApiError && cause.status === 401)) throw new Error(errorText(cause));
    }
    return askToSignIn();
  }

  function close(isSignedIn: boolean) {
    setAnswer(null);
    answer?.(isSignedIn);
  }

  const signInDialog = <SignInDialog open={answer !== null} onClose={() => close(false)} onDone={() => close(true)} />;
  return { signedIn, askToSignIn, signInDialog };
}

function SignInDialog({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: () => void }) {
  const [isNew, setIsNew] = useState(false);

  return (
    <Dialog open={open} onOpenChange={(now) => !now && onClose()}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-2xl p-6 sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{isNew ? t.newAccount : t.signInTitle}</DialogTitle>
          <DialogDescription>{t.signInText}</DialogDescription>
        </DialogHeader>
        <AccountForm isNew={isNew} onChangeKind={setIsNew} onDone={onDone} />
      </DialogContent>
    </Dialog>
  );
}
