"use client";

import { useState } from "react";
import { cn } from "@/lib/utils";
import { planPageUrl, type Plan } from "@/api";

/** One plan, cut out of its page, or its full page. The picture itself never changes. */
export function PlanPage({ plan, choice, className, contain, whole }: {
  plan: Plan;
  choice: Plan["choices"][number];
  className?: string;
  /** Fits the whole picture in a box of fixed height. The parent needs `[container-type:size]`. */
  contain?: boolean;
  /** Shows the full page, with a frame around this plan. */
  whole?: boolean;
}) {
  const [shape, setShape] = useState<number | null>(null);
  const [failed, setFailed] = useState(false);
  const [left, top, right, bottom] = whole ? [0, 0, 1, 1] : choice.box;
  const [wide, high] = [right - left, bottom - top];

  const ratio = shape ? (wide * shape) / high : 4 / 3;

  if (failed) return <p className="p-6 text-sm text-muted-foreground">We could not open this page. Load the screen again.</p>;
  return (
    <div
      className={cn("relative mx-auto w-full overflow-hidden rounded-lg", !shape && "bg-surface-2", className)}
      style={{ aspectRatio: ratio, width: contain ? `min(100%, calc(100cqh * ${ratio}))` : undefined }}
    >
      {/* The API sends this picture only to a signed-in person, so next/image cannot fetch it. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={planPageUrl(plan.id, choice.page)}
        alt={`${choice.label}, page ${choice.page} of your file`}
        loading="lazy"
        decoding="async"
        onLoad={(event) => setShape(event.currentTarget.naturalWidth / event.currentTarget.naturalHeight)}
        onError={() => setFailed(true)}
        className="absolute max-w-none"
        style={{
          width: `${100 / wide}%`,
          height: `${100 / high}%`,
          left: `${(-100 * left) / wide}%`,
          top: `${(-100 * top) / high}%`,
        }}
      />
      {whole && shape && (
        <span
          aria-hidden className="absolute rounded-lg border-2 border-accent"
          style={{
            left: `${choice.box[0] * 100}%`, top: `${choice.box[1] * 100}%`,
            width: `${(choice.box[2] - choice.box[0]) * 100}%`, height: `${(choice.box[3] - choice.box[1]) * 100}%`,
          }}
        />
      )}
    </div>
  );
}
