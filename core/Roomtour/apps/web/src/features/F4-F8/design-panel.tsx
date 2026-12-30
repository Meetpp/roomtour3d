"use client";

import { t } from "@/messages";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { directionName, sentence } from "./format";
import { sideBearing, SIDES, type Level, type Room, type Side } from "./home";
import { FABRICS, hasCurtains, LOOK_IDS, LOOKS, roomFinish, SUGGESTED, WALL_ART, WALL_DESIGNS, wallLook, type LookId, type RoomLook, type Wall } from "./looks";
import { FINISHES, PAINTS, type Finish } from "./materials";
import { Choice, Extra, Extras, Group, Note, RoomSelect, Segments } from "./parts";
import { PictureChoice, Swatches } from "./pictures";
import type { HomeState } from "./state";
import { toDirection } from "./vastu";

/** The three floors that most people choose. "All floors" has the others. */
const MAIN_FLOORS = ["wood", "tile", "marble"] as const;

export function DesignPanel({
  level, room, side, northDeg, state, onRoom, onSide, onLook, onWall, onPaint, onFinish, onRoomLook,
}: {
  level: Level;
  room: Room;
  side: Side;
  northDeg: number;
  state: HomeState;
  onRoom: (id: string) => void;
  onSide: (side: Side) => void;
  onLook: (look: LookId, all: boolean) => void;
  onWall: (sides: Side[], part: Wall) => void;
  /** null brings back the colour of the look. */
  onPaint: (sides: Side[], hex: string | null) => void;
  onFinish: (finish: Finish) => void;
  onRoomLook: (part: Partial<RoomLook>) => void;
}) {
  const look = state.rooms[room.id] as RoomLook | undefined;
  const standard = LOOKS[look?.look ?? "warm"];
  const own = state.wallColours[`${room.id}:${side}`];
  const colour = own ?? standard.wall;
  const wall = wallLook(room, side, state.rooms, state.walls);
  const suggested = SUGGESTED[room.type];
  // The best designs for this room come first.
  const designs = [...suggested, ...WALL_DESIGNS.filter((d) => !suggested.includes(d))];
  const wallName = (value: Side) => sentence(t("colours.wallName", { direction: directionName(toDirection(sideBearing(value, northDeg))) }));

  const floor = state.finishes[room.id] ?? roomFinish(room, look);
  const paints = PAINTS.map((p) => ({ hex: p.hex, name: t(`paint.${p.id}`) }));

  return (
    <div className="space-y-4">
      <RoomSelect level={level} value={room.id} onChange={onRoom} />
      <Group title={t("colours.floor")}>
        <Segments label={t("colours.floor")} value={MAIN_FLOORS.find((f) => f === floor) ?? null} onChange={onFinish}
          options={MAIN_FLOORS.map((value) => ({ value, label: t(`finish.${value}`) }))} />
      </Group>
      <Group title={t("colours.colour")} text={t("design.whichWallText")}>
        <Choice label={t("colours.wall")} columns={2} value={side} onChange={onSide} options={SIDES.map((value) => ({ value, label: wallName(value) }))} />
        <Swatches label={t("colours.colour")} value={colour} onChange={(hex) => onPaint([side], hex)} options={paints} />
        <div className="flex min-h-control items-center justify-between gap-3">
          <Label htmlFor="own-colour">{t("colours.own")}</Label>
          <Input id="own-colour" type="color" className="h-control w-20 shrink-0 cursor-pointer p-1" value={colour} onChange={(e) => onPaint([side], e.target.value.toLowerCase())} />
        </div>
        <Button variant="secondary" className="h-auto min-h-control w-full rounded-full whitespace-normal" onClick={() => onPaint(SIDES, colour)}>{t("colours.all")}</Button>
        {own && <Button variant="ghost" className="h-control w-full rounded-full" onClick={() => onPaint([side], null)}>{t("colours.reset")}</Button>}
      </Group>

      <Extras>
        <Extra title={t("design.look")} text={t("design.lookText")}>
          <PictureChoice label={t("design.lookTitle")} value={look?.look ?? null} onChange={(id) => onLook(id, false)}
            options={LOOK_IDS.map((id) => ({ value: id, label: t(`look.${id}`), picture: { kind: "look", look: id } }))} />
          {look && <Button variant="outline" className="h-auto min-h-control w-full rounded-full whitespace-normal" onClick={() => onLook(look.look, true)}>{t("design.lookAll")}</Button>}
        </Extra>
        <Extra title={t("design.allFloors")}>
          <PictureChoice label={t("design.allFloors")} value={floor} onChange={onFinish}
            options={FINISHES.map((finish) => ({ value: finish, label: t(`finish.${finish}`), picture: { kind: "floor", finish } }))} />
        </Extra>
        <Extra title={t("design.wallTitle")} text={wallName(side)}>
          <PictureChoice label={t("design.wallTitle")} value={wall.design} onChange={(design) => onWall([side], { design })}
            options={designs.map((design) => ({ value: design, label: t(`wall.${design}`), picture: { kind: "wall", design, colour }, suggested: suggested.includes(design) }))} />
        </Extra>
        <Extra title={t("design.art")} text={wallName(side)}>
          <PictureChoice label={t("design.art")} value={wall.art} onChange={(art) => onWall([side], { art })}
            options={WALL_ART.map((art) => ({ value: art, label: t(`art.${art}`), picture: { kind: "art", art, colour } }))} />
        </Extra>
        <Extra title={t(hasCurtains(room.type) ? "design.ceiling" : "design.ceilingTitle")} text={t("design.ceilingText")}>
          <Choice label={t("design.ceilingTitle")} columns={2} value={look?.ceiling ?? standard.ceiling} onChange={(ceiling) => onRoomLook({ ceiling })}
            options={(["plain", "cove"] as const).map((value) => ({ value, label: t(`ceiling.${value}`) }))} />
          {hasCurtains(room.type) && (
            <>
              <div className="flex min-h-control items-center justify-between gap-3">
                <Label htmlFor="fan">{t("design.fan")}</Label>
                <Switch id="fan" checked={look?.fan ?? standard.fan} onCheckedChange={(fan) => onRoomLook({ fan })} />
              </div>
              <h4 className="text-sm">{t("design.curtain")}</h4>
              <Swatches label={t("design.curtain")} value={look?.curtain ?? standard.curtain} onChange={(curtain) => onRoomLook({ curtain })}
                options={[...new Set([...LOOK_IDS.map((id) => LOOKS[id].curtain), ...FABRICS])].map((hex, i) => ({ hex, name: t("design.fabricNumber", { number: i + 1 }) }))} />
            </>
          )}
        </Extra>
      </Extras>
      <Note>{t("label.estimateHelp")}</Note>
    </div>
  );
}
