"use client";

import { useEffect } from "react";
import { useThree } from "@react-three/fiber";

/**
 * In demand mode the canvas draws only when something asks it to, and a React
 * state change is not a pointer event. One frame is also not enough: the
 * shadows and the materials settle over the next few, so a single invalidate
 * on mount leaves the panel blank. This asks for a short burst instead.
 */
export function Redraw({ on }: { on: unknown[] }) {
  const invalidate = useThree((state) => state.invalidate);

  useEffect(() => {
    let frame = 0;
    let id = 0;
    const tick = () => {
      invalidate();
      if (++frame < 8) id = requestAnimationFrame(tick);
    };
    id = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(id);
    // The dependency list is intentionally the caller's values.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, on);

  return null;
}
