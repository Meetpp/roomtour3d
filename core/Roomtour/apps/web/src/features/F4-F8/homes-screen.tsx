import type { CSSProperties } from "react";
import Link from "next/link";
import { cn } from "@/lib/utils";
import { t } from "@/messages";
import { Button } from "@/components/ui/button";
import { money } from "./format";
import { SampleNotice } from "../plan-to-home/parts/screen";
import { KIND_CHIP, KIND_LABEL, KIND_VAR, roomKind, type RoomKind } from "../plan-to-home/room-kind";
import { boundary, buildLevels, HOMES, type Home } from "./home";

const KINDS: RoomKind[] = ["living", "sleeping", "wet", "other"];

export function HomesScreen() {
  return (
    <div className="mx-auto w-full max-w-content space-y-6 px-6 pt-2 pb-10">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl">{t("homes.title")}</h1>
          <p className="text-sm text-muted-foreground">{t("homes.text")}</p>
        </div>
        <SampleNotice>{t("homes.sample")}</SampleNotice>
      </div>
      <ul className="stagger grid gap-4 md:grid-cols-2">
        {HOMES.map((home, index) => {
          const rooms = buildLevels(home, home.floors).reduce((sum, l) => sum + l.rooms.length, 0);
          return (
            <li key={home.id} className="panel overflow-hidden" style={{ "--stagger-index": index } as CSSProperties}>
              <PlanPicture home={home} />
              <div className="space-y-4 p-6">
                <div>
                  <h2 className="text-xl">{home.name}</h2>
                  <p className="text-sm text-muted-foreground">{t(`homes.${home.kind}`)} · {home.place.name}</p>
                  <p className="text-sm text-muted-foreground">{t("homes.rooms", { count: rooms })} · {money(home.price.amount, home.price.currency)}</p>
                </div>
                <ul className="flex flex-wrap gap-2">
                  {KINDS.map((kind) => (
                    <li key={kind} className={cn("rounded-full px-2.5 py-1 text-xs font-medium", KIND_CHIP[kind])}>{KIND_LABEL[kind]}</li>
                  ))}
                </ul>
                <div className="flex flex-wrap gap-2">
                  <Button variant="secondary" className="rounded-full px-4" nativeButton={false} render={<Link href={`/homes/${home.id}`} />}>{t("homes.open")}</Button>
                </div>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function PlanPicture({ home }: { home: Home }) {
  const [level] = buildLevels(home, home.floors);
  return (
    <svg viewBox="-1 -1 14 12" className="h-56 w-full border-b border-border bg-surface-2/50" aria-hidden>
      {level.rooms.map((r) => (
        <rect key={r.id} x={r.x} y={r.y} width={r.w} height={r.d} 
          fill={KIND_VAR[roomKind(r)]} fillOpacity={0.14} stroke={KIND_VAR[roomKind(r)]} strokeOpacity={0.5} strokeWidth={0.08} />
      ))}
      {level.openings.map((o) => {
        const flat = level.rooms.some((r) => (["top", "bottom"] as const).some((s) => {
          const b = boundary(r, s);
          return Math.abs(b.at - o.y) < 0.01 && o.x > b.from && o.x < b.to;
        }));
        return (
          <line key={o.id} strokeWidth={0.2} className={o.kind === "window" ? "stroke-foreground" : "stroke-surface-2"}
            x1={flat ? o.x - o.width / 2 : o.x} x2={flat ? o.x + o.width / 2 : o.x}
            y1={flat ? o.y : o.y - o.width / 2} y2={flat ? o.y : o.y + o.width / 2} />
        );
      })}
    </svg>
  );
}
