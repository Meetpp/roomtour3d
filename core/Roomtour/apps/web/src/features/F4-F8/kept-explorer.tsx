"use client";

import { useCallback, useState } from "react";
import { keepChanges, otherCopy, readChanges, sameHome } from "../F11/own-changes";
import { Explorer } from "./explorer";
import type { Home } from "./home";
import { firstState, type HomeState } from "./state";

/** The 3D view of a sample home. The device keeps the changes that nobody saved, so they are still there after a different page. */
export function KeptExplorer({ home }: { home: Home }) {
  const [start] = useState(() => firstState(home));
  const [other] = useState(() => otherCopy(home.id, location.search));
  const [kept] = useState(() => readChanges(home, other, start));
  // Read the address each time: a save changes it to the own copy.
  const onState = useCallback((state: HomeState, saved: HomeState) =>
    keepChanges(home.id, otherCopy(home.id, location.search), sameHome(state, saved) ? null : state), [home.id]);
  return <Explorer home={home} start={start} kept={kept} onState={onState} onSaved={() => keepChanges(home.id, other, null)} />;
}
