"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { ApiError } from "@/api";
import { Waiting } from "./parts";
import { askMe, errorText, signInPath } from "./session";

/**
 * Shows its content only to a signed-in person, and sends everyone else to /login. After the
 * sign-in they come back to the page that they opened.
 * The sign-in is checked again on each page change, so an ended session is caught.
 * The server still checks every request. This only picks the screen.
 */
export function AuthGuard({ pathname, children }: { pathname: string; children: ReactNode }) {
  const router = useRouter();
  const [signedIn, setSignedIn] = useState(false);
  const [error, setError] = useState("");

  const check = useCallback(async () => {
    setError("");
    try {
      await askMe();
      setSignedIn(true);
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 401) {
        setSignedIn(false);
        router.replace(signInPath());
      } else {
        setError(errorText(cause));
      }
    }
  }, [router]);

  useEffect(() => {
    check();
  }, [check, pathname]);

  if (!signedIn) {
    return (
      <div className="flex h-dvh flex-col bg-background">
        <Waiting error={error} retry={check} />
      </div>
    );
  }

  return children;
}
