import Link from "next/link";
import type { ReactNode } from "react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import type { PlanError } from "../use-plan";

export function PlanErrorAlert({ error, title, children }: { error: PlanError; title: string; children?: ReactNode }) {
  return (
    <Alert variant="destructive" className="animate-[var(--animate-rise)]">
      <AlertTitle>{error.signIn ? "Sign in first" : title}</AlertTitle>
      <AlertDescription className="space-y-3">
        <p>{error.signIn ? "A plan belongs to an account, so we need to know who you are." : error.message}</p>
        {error.signIn ? (
          <Button variant="outline" render={<Link href="/login" />} nativeButton={false}>
            Sign in
          </Button>
        ) : (
          children
        )}
      </AlertDescription>
    </Alert>
  );
}
