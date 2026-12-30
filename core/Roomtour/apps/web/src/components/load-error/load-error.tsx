"use client";

import dynamic from "next/dynamic";
import { RotateCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { en } from "@/i18n/en";

// The player stays off the screens that load without an error. If it cannot be fetched
// (the network is down), the words and the button still show.
const HouseAnimation = dynamic(
  () => import("./house-animation").catch(() => ({ default: () => null })),
  { ssr: false },
);

/** A read from the API failed: what happened, and a way to try again. */
export function LoadError({ text, retry }: { text: string; retry: () => void }) {
  return (
    <Empty role="alert" className="panel animate-[var(--animate-rise)] py-10">
      <EmptyHeader>
        <div className="mb-2 h-36 w-38">
          <HouseAnimation />
        </div>
        <EmptyTitle className="text-xl">{en.auth.loadFailed}</EmptyTitle>
        <EmptyDescription>{text}</EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <Button variant="secondary" className="h-10 rounded-full px-4" onClick={retry}>
          <RotateCw />
          {en.auth.retry}
        </Button>
      </EmptyContent>
    </Empty>
  );
}
