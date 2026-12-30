"use client";

import { useMemo } from "react";
import type { Home } from "../../sample";
import { buildHome, type HomeModel } from "./geometry";

export function useHomeModel(home: Home): HomeModel {
  return useMemo(() => buildHome(home), [home]);
}
