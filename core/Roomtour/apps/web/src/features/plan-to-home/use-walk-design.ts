"use client";

import { useEffect, useMemo, useState } from "react";
import { getPlanDesign, type PlanHome } from "@/api";
import { buildLevels, type Home, type Level } from "../F4-F8/home";
import { mergeDesign, type HomeDesign } from "../F4-F8/plan-design";
import { firstState } from "../F4-F8/state";
import { toExplorerHome } from "./to-explorer";

export type WalkDesign = { home: Home; levels: Level[]; design: HomeDesign };

/** The home as the 3D view shows it: with the saved design, or with the basic furniture. Null while it loads. */
export function useWalkDesign(id: string, planHome: PlanHome): { shown: WalkDesign | null; failed: boolean } {
  const [answer, setAnswer] = useState<{ saved: HomeDesign | null; failed: boolean } | null>(null);

  useEffect(() => {
    let on = true;
    getPlanDesign<HomeDesign>(id).then(
      ({ design }) => on && setAnswer({ saved: design, failed: false }),
      () => on && setAnswer({ saved: null, failed: true }),
    );
    return () => { on = false; };
  }, [id]);

  const shown = useMemo(() => {
    if (!answer) return null;
    const home = toExplorerHome({ id, name: "" }, planHome);
    const levels = buildLevels(home, home.floors);
    const first = firstState(home);
    return { home, levels, design: answer.saved ? mergeDesign(levels, first, answer.saved) : first };
  }, [id, planHome, answer]);

  return { shown, failed: !!answer?.failed };
}
