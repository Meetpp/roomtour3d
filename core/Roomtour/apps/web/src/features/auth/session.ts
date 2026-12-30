"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { ApiError, forgetMe, getMe, knownMe, logout, wasSignedIn, type Me } from "@/api";
import { en } from "@/i18n/en";
import { loginPath, safeNext } from "./next-path";
import { firstPage } from "@/components/shell/role-menu";

/** A business that waits for approval can do nothing yet, so it gets no menu. */
export const isWaiting = (me: Me | null | undefined): boolean =>
  !!me?.organization && me.organization.status !== "approved";

const OFFER_SEEN = "toptable.plan-offer.";

/** An owner sees the plan offer one time, at the first entry after the approval. This browser remembers it. */
export const rememberPlanOffer = (organizationId: string) => localStorage.setItem(OFFER_SEEN + organizationId, "1");

const hasPlanOffer = (me: Me): boolean =>
  me.role === "owner" &&
  me.organization?.status === "approved" &&
  typeof localStorage !== "undefined" &&
  !localStorage.getItem(OFFER_SEEN + me.organization.id);

/** The page after sign-in: the first tab of the role (kb/15, section 1). */
export function landingPath(me: Me): string {
  if (me.role !== "platform_admin" && isWaiting(me)) return "/pending";
  return hasPlanOffer(me) ? "/choose-plan" : firstPage(me.role);
}

/** The page that ?next= asks for. A business that waits always goes to its own page. */
export const pathAfterSignIn = (me: Me): string =>
  (isWaiting(me) ? null : safeNext(new URLSearchParams(window.location.search).get("next"))) ?? landingPath(me);

/** Where a person with no session goes. After the sign-in, they come back to this page. */
export const signInPath = (): string =>
  loginPath(window.location.pathname + window.location.search, wasSignedIn());

/** For the pages of a visitor: a person who is signed in goes to their own page. */
export function useSkipWhenSignedIn() {
  const router = useRouter();
  useEffect(() => {
    let open = true;
    askMe().then(
      (me) => open && router.replace(pathAfterSignIn(me)),
      () => {}, // Not signed in, or no answer: the form is the right page.
    );
    return () => {
      open = false;
    };
  }, [router]);
}

export function errorText(error: unknown): string {
  return error instanceof ApiError ? error.message : en.auth.failed;
}

/**
 * Preview only. With a role here, the app shows the screens as a sample user and never asks
 * the API who is signed in. The server still checks every other request. Empty means off.
 */
const previewRole = process.env.NEXT_PUBLIC_PREVIEW_ROLE as Me["role"] | undefined;

const previewUser: Me | null = previewRole
  ? {
      id: "preview",
      name: "Sample user (preview)",
      email: "sample@example.com",
      role: previewRole,
      ...previewBusiness(previewRole),
    }
  : null;

function previewBusiness(role: Me["role"]): Pick<Me, "organization" | "organizations"> {
  if (role === "individual" || role === "platform_admin") return { organization: null, organizations: [] };
  const organization = { id: "preview", name: "Sample business", status: "approved", reason: null } as const;
  return { organization, organizations: [organization] };
}

let asking: Promise<Me> | null = null;

/**
 * Who is signed in. The guard, the menu, the top bar and the page all ask at the same time,
 * so they share one request: the API allows only a number of requests each minute.
 */
export function askMe(): Promise<Me> {
  if (previewUser) return Promise.resolve(previewUser);
  asking ??= getMe()
    .catch((cause) => {
      if (cause instanceof ApiError && cause.status === 401) forgetMe();
      throw cause;
    })
    .finally(() => {
      asking = null;
    });
  return asking;
}

/**
 * The signed-in user, for a page that needs one. Sends visitors to /login.
 * The server still checks every request. This only picks the screen.
 */
export function useMe() {
  const router = useRouter();
  // Starts with the person we already know, so a change of page keeps the screen.
  const [me, setMe] = useState<Me | null>(knownMe);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setError("");
    try {
      setMe(await askMe());
    } catch (cause) {
      setMe(null);
      if (cause instanceof ApiError && cause.status === 401) router.replace(signInPath());
      else setError(errorText(cause));
    }
  }, [router]);

  useEffect(() => {
    load();
  }, [load]);

  async function signOut() {
    try {
      await logout();
      setMe(null);
      router.replace("/login");
    } catch (cause) {
      setError(errorText(cause));
    }
  }

  return { me, error, reload: load, signOut };
}

/**
 * For the frame: the signed-in user, null for a visitor, undefined while loading.
 * Checked again on each page change.
 */
export function useNavUser(pathname: string): Me | null | undefined {
  const [me, setMe] = useState<Me | null>();

  useEffect(() => {
    askMe().then(setMe, (cause) => {
      const signedOut = cause instanceof ApiError && cause.status === 401;
      // A server that does not answer is no sign-out: the person keeps their menu.
      setMe((known) => (signedOut ? null : (known ?? null)));
    });
  }, [pathname]);

  return me;
}
