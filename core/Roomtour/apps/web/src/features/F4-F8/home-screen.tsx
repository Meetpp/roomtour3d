"use client";

import dynamic from "next/dynamic";
import { t } from "@/messages";
import { Skeleton } from "@/components/ui/skeleton";
import { findHome } from "./home";

export const HomeLoading = () => (
  <div role="status" aria-label={t("view.loading")} className="flex flex-1 flex-col gap-4 px-4 pb-4 lg:flex-row-reverse">
    <Skeleton className="h-[52dvh] rounded-2xl lg:h-auto lg:flex-1" />
    <Skeleton className="h-96 rounded-2xl lg:h-auto lg:w-104" />
  </div>
);

// The 3D view, the date of today and the saved copy exist only in the browser.
const Explorer = dynamic(() => import("./kept-explorer").then((m) => m.KeptExplorer), { ssr: false, loading: HomeLoading });

export function HomeScreen({ id }: { id: string }) {
  const home = findHome(id);
  return home ? <Explorer key={id} home={home} /> : null;
}
