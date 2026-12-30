"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type ComponentType, type ReactNode } from "react";
import { ArrowLeft, FlaskConical, Globe, Lock, ShieldX, UserCheck } from "lucide-react";
import { ApiError, type LinkAccess } from "@/api";
import { IconHeading } from "@/components/icon-heading";
import { Badge } from "@/components/ui/badge";
import { LoadError as TryAgain } from "@/components/load-error/load-error";
import { Button } from "@/components/ui/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { errorText } from "@/features/auth/session";
import { en } from "@/i18n/en";

const t = en.access;

/** A control that a thumb can hit: a pill of 40px. */
export const PILL = "h-10 rounded-full px-4";

/** `useLoad` gives this as `reload` for a project that the person cannot open: a second try cannot help. */
const NO_SECOND_TRY = async () => {};

/** A read from the API failed: a way to try again, or the way to the projects that the person can open. */
export function LoadError({ text, retry }: { text: string; retry: () => void }) {
  if (retry !== NO_SECOND_TRY) return <TryAgain text={text} retry={retry} />;
  return (
    <Empty role="alert" className="panel py-10">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <ShieldX />
        </EmptyMedia>
        <EmptyTitle>{t.noProjectTitle}</EmptyTitle>
        <EmptyDescription>{text}</EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <Button className={PILL} nativeButton={false} render={<Link href="/projects" />}>
          {t.goToProjects}
        </Button>
      </EmptyContent>
    </Empty>
  );
}

/** Read from the API. A visitor with no sign-in goes to the sign-in page. */
export function useLoad<T>(read: () => Promise<T>) {
  const router = useRouter();
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState("");
  const [isRefused, setIsRefused] = useState(false);
  const latest = useRef(read);
  useEffect(() => {
    latest.current = read;
  });

  const reload = useCallback(async () => {
    setError("");
    try {
      setData(await latest.current());
    } catch (cause) {
      const status = cause instanceof ApiError ? cause.status : 0;
      if (status === 401) return router.replace("/login");
      setIsRefused((status === 403 || status === 404) && window.location.pathname.startsWith("/projects/"));
      setError(errorText(cause));
    }
  }, [router]);

  useEffect(() => {
    reload();
    // Next.js keeps a page that you leave in memory, and shows it again when you come back.
    // Without this, the next person on this tab sees the data of the last one for a moment.
    return () => setData(null);
  }, [reload]);

  return { data, setData, error, reload: isRefused ? NO_SECOND_TRY : reload };
}

export function Page({
  icon,
  title,
  count,
  titleAs: Title = "h1",
  text,
  filters,
  back,
  action,
  children,
}: {
  /** For the first page of a menu item. A page inside it has no icon. */
  icon?: ComponentType<{ className?: string }>;
  title: string;
  /** With an icon only: the number of rows, and the filters of header-filters.tsx. */
  count?: number;
  filters?: ReactNode;
  /** "p" on a page where a part inside has the `h1`, such as the 3D view. It looks the same. */
  titleAs?: "h1" | "p";
  text?: string;
  /** On a phone: an arrow beside the title, as in an app. A laptop shows the words in `action`. */
  back?: { href: string; label: string };
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="mx-auto w-full max-w-content shrink-0 space-y-6 px-4 pt-2 pb-10 sm:px-6">
      {icon ? (
        <IconHeading icon={icon} title={title} count={count} text={text} filters={filters} action={action} />
      ) : (
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex min-w-0 items-center gap-2">
          {back && (
            <Button
              variant="ghost"
              size="icon"
              className="-ml-2 size-control shrink-0 rounded-full md:hidden"
              aria-label={back.label}
              nativeButton={false}
              render={<Link href={back.href} />}
            >
              <ArrowLeft className="size-5" />
            </Button>
          )}
          <div className="min-w-0 space-y-1">
            <Title className="text-2xl font-medium tracking-tight break-words">{title}</Title>
            {text && <p className="text-sm text-muted-foreground">{text}</p>}
          </div>
        </div>
        {action}
      </div>
      )}
      {children}
    </div>
  );
}

export function Rows({ count = 3, className = "h-28" }: { count?: number; className?: string }) {
  return (
    <div role="status" aria-label={en.auth.loading} className="space-y-3">
      {Array.from({ length: count }, (_, index) => (
        <Skeleton key={index} className={`rounded-2xl ${className}`} />
      ))}
    </div>
  );
}

const ACCESS_ICON = { private: Lock, people: UserCheck, anyone: Globe };

export function AccessBadge({ access }: { access: LinkAccess }) {
  const Icon = ACCESS_ICON[access];
  return (
    <Badge variant="secondary">
      <Icon aria-hidden />
      {t.accessNames[access]}
    </Badge>
  );
}

export function SampleBadge() {
  return (
    <Badge variant="outline">
      <FlaskConical aria-hidden />
      {t.sample}
    </Badge>
  );
}
