"use client";

import type { ReactNode } from "react";
import { CircleAlert, CircleCheck, Info, TriangleAlert } from "lucide-react";
import {
  createToastManager,
  Toast,
  toast,
  ToastAction,
  ToastClose,
  ToastContent,
  ToastDescription,
  ToastPortal,
  ToastProvider,
  ToastTitle,
  ToastViewport,
  useToastManager,
} from "@/components/ui/toast";
import { cn } from "@/lib/utils";

/**
 * The one place for the small messages after an action.
 *
 *   notify.success("Lead saved");
 *   notify.error("Not saved", { text: "Try again.", place: "top-center", seconds: 10 });
 *
 * Change `NOTIFY` to move all of them, or to show them longer.
 */
export const NOTIFY: { place: NotifyPlace; seconds: number; atOnce: number } = {
  place: "bottom-right",
  seconds: 5,
  atOnce: 3,
};

export type NotifyPlace = "top-left" | "top-center" | "top-right" | "bottom-left" | "bottom-center" | "bottom-right";
export type NotifyKind = "success" | "error" | "warning" | "info";
type Options = {
  /** A second line under the title. */
  text?: ReactNode;
  place?: NotifyPlace;
  /** 0: it stays until the person closes it. */
  seconds?: number;
};

// On a phone, a message is as wide as the screen. It stays clear of the bar at the top and the menu at the bottom.
const PLACES: Record<NotifyPlace, string> = {
  "top-left": "sm:right-auto sm:left-4 md:left-[calc(var(--spacing-sidebar-collapsed)+1rem)]",
  "top-center": "sm:right-4 sm:left-4 sm:mx-auto",
  "top-right": "",
  "bottom-left": "sm:right-auto sm:left-4 md:left-[calc(var(--spacing-sidebar-collapsed)+1rem)]",
  "bottom-center": "sm:right-4 sm:left-4 sm:mx-auto",
  "bottom-right": "",
};
const TOP = "top-[calc(var(--spacing-topbar)+0.5rem)] bottom-auto";
const BOTTOM = "bottom-[calc(var(--spacing-appbar)+1rem)] md:bottom-4";

const MOTION =
  "[transition:transform_var(--duration-slow)_var(--ease-emphasized),opacity_var(--duration-base)_var(--ease-standard)]";
/** The part from shadcn stands at the bottom and grows up. At the top, each direction turns around. */
const FROM_TOP = cn(
  "top-0 bottom-auto origin-top after:top-auto after:bottom-full",
  "[--offset-y:calc(var(--toast-offset-y)+calc(var(--toast-index)*var(--gap))+var(--toast-swipe-movement-y))]",
  "[transform:translateX(var(--toast-swipe-movement-x))_translateY(calc(var(--toast-swipe-movement-y)+(var(--toast-index)*var(--peek))+(var(--shrink)*var(--height))))_scale(var(--scale))]",
  "data-starting-style:[transform:translateY(-150%)]",
  "[&[data-ending-style]:not([data-limited]):not([data-swipe-direction])]:[transform:translateY(-150%)]"
);

const ICONS = {
  success: <CircleCheck aria-hidden className="size-5 shrink-0 text-success" />,
  error: <CircleAlert aria-hidden className="size-5 shrink-0 text-destructive" />,
  warning: <TriangleAlert aria-hidden className="size-5 shrink-0 text-warning" />,
  info: <Info aria-hidden className="size-5 shrink-0 text-muted-foreground" />,
};

const names = Object.keys(PLACES) as NotifyPlace[];
// `toast` of shadcn is the manager of the usual place, so an older `toast.add` shows there too.
const managers = Object.fromEntries(
  names.map((place) => [place, place === NOTIFY.place ? toast : createToastManager()])
) as Record<NotifyPlace, typeof toast>;

function show(kind: NotifyKind, title: string, { text, place = NOTIFY.place, seconds = NOTIFY.seconds }: Options = {}) {
  return managers[place].add({
    type: kind,
    title,
    description: text,
    timeout: seconds * 1000,
    // A screen reader says an error at once.
    priority: kind === "error" ? "high" : "low",
  });
}

export const notify = {
  success: (title: string, options?: Options) => show("success", title, options),
  error: (title: string, options?: Options) => show("error", title, options),
  warning: (title: string, options?: Options) => show("warning", title, options),
  info: (title: string, options?: Options) => show("info", title, options),
};

/** Shows the messages of every page. Only in `app/layout.tsx`. */
export function Notifications() {
  return names.map((place) => (
    <ToastProvider key={place} toastManager={managers[place]} timeout={NOTIFY.seconds * 1000} limit={NOTIFY.atOnce}>
      <Place place={place} />
    </ToastProvider>
  ));
}

function Place({ place }: { place: NotifyPlace }) {
  const { toasts } = useToastManager();
  const atTop = place.startsWith("top");
  if (!toasts.length && place !== NOTIFY.place) return null;
  return (
    <ToastPortal>
      <ToastViewport className={cn(atTop ? TOP : BOTTOM, PLACES[place])}>
        {toasts.map((item) => (
          <Toast
            key={item.id}
            toast={item}
            swipeDirection={[atTop ? "up" : "down", place.endsWith("left") ? "left" : "right"]}
            className={cn("shadow-overlay", MOTION, atTop && FROM_TOP)}
          >
            <ToastContent>
              {ICONS[item.type as NotifyKind]}
              <div className="flex min-w-0 flex-1 flex-col gap-0.5 break-words">
                <ToastTitle />
                <ToastDescription />
              </div>
              <ToastAction />
              <ToastClose className="rounded-full" />
            </ToastContent>
          </Toast>
        ))}
      </ToastViewport>
    </ToastPortal>
  );
}
