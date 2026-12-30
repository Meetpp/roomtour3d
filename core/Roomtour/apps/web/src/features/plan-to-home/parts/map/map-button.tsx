"use client";

import { Satellite } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import type { Home } from "../../sample";
import { ROOMS } from "./building-layer";
import { PropertyMap, type Site } from "./property-map";

/** Opens the satellite map over a 3D screen. The screen below keeps its state. */
export function MapButton({ home, site, search }: { home: Home; site: Site; search?: boolean }) {
  return (
    <Dialog>
      <DialogTrigger render={<Button variant="secondary" className="h-10 rounded-full" />}>
        <Satellite className="size-4" />
        On the map
      </DialogTrigger>
      <DialogContent className="flex h-[92dvh] flex-col rounded-2xl sm:max-w-5xl">
        <div className="space-y-1 pr-10">
          <DialogTitle>Your home on the map</DialogTitle>
          <DialogDescription>{site.address?.name ?? "Find the plot and put your home on it."}</DialogDescription>
        </div>
        <PropertyMap home={home} shape={ROOMS} site={site} search={search} className="flex-1 overflow-y-auto" />
      </DialogContent>
    </Dialog>
  );
}
