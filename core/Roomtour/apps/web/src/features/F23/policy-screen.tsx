"use client";

import { useEffect, useState } from "react";
import { getPolicy, type Policy } from "@/api";
import { Brand } from "@/components/shell/brand";
import { LoadError } from "@/components/load-error/load-error";
import { Skeleton } from "@/components/ui/skeleton";
import { errorText } from "@/features/auth/session";
import { en } from "@/i18n/en";
import { PolicyBody, PolicyVersionLine } from "./policy-body";
import { VisitsChoice } from "./visits-choice";

/** Read the policy that is online. */
export function usePolicy() {
  const [policy, setPolicy] = useState<Policy | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [asked, setAsked] = useState(0);

  useEffect(() => {
    let here = true;
    getPolicy().then(
      (now) => here && (setPolicy(now), setError(null)),
      (cause: unknown) => here && setError(cause),
    );
    return () => {
      here = false;
    };
  }, [asked]);

  return { policy, error, reload: () => setAsked((count) => count + 1) };
}

/** The public page. Everybody reads it, with no sign-in. */
export function PolicyScreen() {
  const { policy, error, reload } = usePolicy();
  return (
    <main className="mx-auto w-full max-w-2xl shrink-0 space-y-6 px-6 py-6">
      <Brand href="/" />
      {error ? (
        <LoadError text={errorText(error)} retry={reload} />
      ) : policy ? (
        <article className="space-y-6">
          <div className="space-y-2">
            <h1 className="text-3xl font-medium tracking-tight text-balance">{policy.title}</h1>
            <PolicyVersionLine policy={policy} />
          </div>
          <PolicyBody text={policy.text} />
        </article>
      ) : (
        <PolicyLoading />
      )}
      {/* Also when the text does not load: a person can always stop the count. */}
      {(policy || !!error) && <VisitsChoice />}
    </main>
  );
}

export function PolicyLoading() {
  return (
    <div role="status" aria-label={en.auth.loading} className="space-y-6">
      <div className="space-y-2">
        <Skeleton className="h-9 w-56" />
        <Skeleton className="h-5 w-72 max-w-full" />
      </div>
      {[0, 1, 2, 3].map((key) => (
        <div key={key} className="space-y-3">
          <Skeleton className="h-7 w-48" />
          <Skeleton className="h-16 w-full" />
        </div>
      ))}
    </div>
  );
}
