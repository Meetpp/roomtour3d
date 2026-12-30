"use client";

import type { ReactNode } from "react";
import { Download } from "lucide-react";
import { t } from "@/messages";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { roomSize, type Units } from "./format";
import { wholeRooms, type Level, type Room } from "./home";
import { MiniPlan, type PoseStore } from "./mini-plan";
import { Note, RoomChoice, TimeSlider } from "./parts";

const Title = ({ title, text }: { title: string; text?: string }) => (
  <div className="space-y-1">
    <h2 className="text-lg">{title}</h2>
    {text && <p className="text-sm text-muted-foreground">{text}</p>}
  </div>
);

type Place = { level: Level; room: Room; onRoom: (id: string) => void; minutes: number; onMinutes: (minutes: number) => void };

/** "Walk": where the person stands, and where to go next. */
export function WalkPanel({ level, room, onRoom, pose, minutes, onMinutes, furniture, onFurniture }: Place & {
  pose: PoseStore;
  furniture: boolean;
  onFurniture: (on: boolean) => void;
}) {
  return (
    <div className="space-y-5">
      <div>
        <Title title={t("walk.title")} />
        <p className="mt-1 text-sm text-muted-foreground any-pointer-coarse:hidden">{t("walk.help")}</p>
        <p className="mt-1 hidden text-sm text-muted-foreground any-pointer-coarse:block">{t("walk.helpTouch")}</p>
      </div>
      <MiniPlan level={level} selected={room.id} onRoom={onRoom} pose={pose} />
      <RoomChoice level={level} value={room.id} onChange={onRoom} />
      <TimeSlider minutes={minutes} onChange={onMinutes} />
      <div className="flex min-h-control items-center justify-between gap-3">
        <Label htmlFor="walk-furniture">{t("fit.basic")}</Label>
        <Switch id="walk-furniture" checked={furniture} onCheckedChange={onFurniture} />
      </div>
    </div>
  );
}

export type ImageState = "idle" | "busy" | "saved" | "failed";

/** "Images": go to a place, and save what the 3D view shows. */
export function ImagesPanel({ level, room, onRoom, minutes, onMinutes, image, onSave, canSave, clip }: Place & {
  image: ImageState;
  onSave: () => void;
  canSave: boolean;
  /** The button for a video clip (F10). */
  clip: ReactNode;
}) {
  const busy = image === "busy";
  return (
    <div className="space-y-5">
      <Title title={t("images.title")} text={t("images.text")} />
      <RoomChoice level={level} value={room.id} onChange={onRoom} />
      <TimeSlider minutes={minutes} onChange={onMinutes} />
      {canSave ? (
        // The share page (F11) finds this button by its label.
        <Button variant="secondary" className="h-control w-full rounded-full" aria-label={t("view.saveImage")} aria-busy={busy} disabled={busy} onClick={onSave}>
          {busy ? <Spinner aria-hidden /> : <Download />}{t("view.saveImage")}
        </Button>
      ) : (
        <p className="text-sm text-muted-foreground">{t("images.signIn")}</p>
      )}
      <p role="status" className="text-sm empty:hidden">
        {busy ? t("view.savingImage") : image === "saved" ? t("view.imageSaved") : null}
      </p>
      {canSave && clip}
      {image === "failed" && <Alert variant="destructive"><AlertDescription>{t("view.imageFailed")}</AlertDescription></Alert>}
      <Note>{t("images.label")}</Note>
    </div>
  );
}

/** "Plan": the drawing and the size of each room. */
export function PlanPanel({ level, units }: { level: Level; units: Units }) {
  return (
    <div className="space-y-5">
      <Title title={t("plan.title")} />
      <MiniPlan level={level} names />
      <section className="space-y-2">
        <h3 className="flex items-center gap-2 text-base">
          {t("plan.sizes")}<Badge title={t("label.estimateHelp")} className="bg-warning/15 text-warning">{t("label.estimate")}</Badge>
        </h3>
        <ul className="divide-y divide-border text-sm">
          {wholeRooms(level).map(({ room: r, parts }) => (
            <li key={r.id} className="flex justify-between gap-3 py-2.5">
              <span className="min-w-0 break-words">{r.name}</span>
              {/* An L shape has one line for each part, so the sizes never push the name away. */}
              <span className="shrink-0 text-right text-muted-foreground tabular-nums">
                {parts.map((part, i) => <span key={part.id} className="block">{i > 0 && "+ "}{roomSize(part, units)}</span>)}
              </span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
