"use client";

import { useEffect, useState } from "react";
import { LoadError } from "@/components/load-error/load-error";
import { PageSkeleton } from "@/components/page-skeleton";
import { en } from "@/i18n/en";
import { isMissingPart, loadsAgain } from "@/lib/old-page";

const KEY = "old-page-loaded";

/** When a page breaks. A page from before a deployment loads again by itself, because the new version has different files. */
export default function PageError({ error }: { error: unknown }) {
  const [again] = useState(() => {
    try {
      const last = sessionStorage.getItem(KEY);
      return loadsAgain(error, { online: navigator.onLine, last: last ? Number(last) : null, now: Date.now() });
    } catch {
      return false; // We cannot count the loads, so the person decides.
    }
  });

  useEffect(() => {
    if (!again) return;
    sessionStorage.setItem(KEY, String(Date.now()));
    window.location.reload();
  }, [again]);

  if (again) return <PageSkeleton layout="viewer" />;
  return (
    <div className="mx-auto w-full max-w-content px-4 pt-2 pb-10 sm:px-6">
      <LoadError
        text={isMissingPart(error) ? en.shared.outdated : en.pageError}
        retry={() => window.location.reload()}
      />
    </div>
  );
}
