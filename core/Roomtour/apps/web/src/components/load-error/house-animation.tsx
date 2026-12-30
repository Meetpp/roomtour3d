"use client";

import { LottieLight } from "lottie-react";
import { usePrefersReducedMotion } from "@/features/plan-to-home/parts/three/use-tokens";
import house from "./house.json";

// The colours in house.json are placeholders. Each layer has a class, so the tokens colour it.
const COLOURS = [
  "[&_.house_path]:stroke-muted-foreground",
  "[&_.door_path]:stroke-muted-foreground",
  "[&_.glow_path]:fill-surface-2",
  "[&_.badge_path]:fill-destructive",
  "[&_.mark_path]:stroke-background",
].join(" ");

/** A house that draws itself once, then gets a warning mark. */
export default function HouseAnimation() {
  const still = usePrefersReducedMotion();
  return (
    <LottieLight
      // A new player when the setting changes: the segment is read at the start only.
      key={String(still)}
      aria-hidden
      src={house}
      loop={false}
      autoplay
      // With reduced motion, show the last frame and nothing moves.
      segment={still ? [89, 90] : undefined}
      className={`size-full ${COLOURS}`}
    />
  );
}
