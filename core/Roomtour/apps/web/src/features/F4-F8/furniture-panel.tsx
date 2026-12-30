"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, RotateCw, Trash2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { t } from "@/messages";
import { Choice } from "@/components/choice";
import { FieldError } from "@/components/ui/field";
import { useFormErrors } from "@/hooks/use-form-errors";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { findPlace, MIDDLE, NO_FLOOR, SOFT, STYLES, styleOf, styleSize, USER_TYPES, WALK, type FitResult, type Item, type ItemType, type Rotation, type Style } from "./fit";
import { fromInput, length, lengthUnit, toInput, type Units } from "./format";
import type { Home, Level, Room } from "./home";
import { FABRICS, facing } from "./looks";
import { isModel } from "./models";
import { PictureChoice, Swatches } from "./pictures";
import { Extra, Extras, Group, Note, ResultCard, RoomSelect } from "./parts";

const MIN = 0.1, MAX = 10;

export function fitReason(result: FitResult, r: Room, units: Units): string {
  if (result.fit !== "no") {
    return t(`fit.reason.${result.fit}`, { free: length(result.free, units), walk: length(WALK, units) });
  }
  return t(`fit.reason.${result.reason}`, {
    by: "by" in result ? length(result.by, units) : "",
    width: length(r.w, units),
    depth: length(r.d, units),
  });
}

const FitBadge = ({ result }: { result: FitResult }) => (
  <Badge
    variant={result.fit === "no" ? "destructive" : "secondary"}
    className={cn(result.fit === "fits" && "bg-success/15 text-success", result.fit === "tight" && "bg-warning/15 text-warning")}
  >
    {t(`fit.${result.fit}`)}
  </Badge>
);

export function FurniturePanel({
  home, level, room, onRoom, items, fits, units, selected, onSelect, onItems, onDrag, basic, onBasic,
}: {
  home: Home;
  level: Level;
  room: Room;
  onRoom: (id: string) => void;
  items: Item[];
  fits: Map<string, FitResult>;
  units: Units;
  selected: string | null;
  onSelect: (id: string | null) => void;
  onItems: (change: (items: Item[]) => Item[]) => void;
  /** The user drags a new item to the 3D view. */
  onDrag: (item: Item) => void;
  basic: boolean;
  onBasic: (on: boolean) => void;
}) {
  const inRoom = items.filter((i) => i.roomId === room.id);
  const item = inRoom.find((i) => i.id === selected);
  /** The piece of the last check, until the person keeps it or removes it. */
  const [trial, setTrial] = useState<string | null>(null);
  const card = useRef<HTMLDivElement>(null);
  // A tap on a piece in the 3D view shows its buttons. After a check, the result stays in view.
  useEffect(() => {
    if (selected && selected !== trial) card.current?.scrollIntoView({ block: "nearest" });
  }, [selected, trial]);
  const change = (part: (item: Item) => Partial<Item>) =>
    onItems((all) => all.map((i) => (i.id === selected ? { ...i, ...part(i) } : i)));
  const moves = [
    { label: t("fit.left"), icon: ArrowLeft, x: -0.1, y: 0 }, { label: t("fit.up"), icon: ArrowUp, x: 0, y: -0.1 },
    { label: t("fit.down"), icon: ArrowDown, x: 0, y: 0.1 }, { label: t("fit.right"), icon: ArrowRight, x: 0.1, y: 0 },
  ];

  return (
    <div className="space-y-4">
      <RoomSelect level={level} value={room.id} onChange={onRoom} />

      {/* A new key clears the last result when the room or the units change. */}
      <AddForm key={`${room.id}-${units}`} {...{ home, level, room, items, fits, units, onDrag, onItems, onSelect, trial, onTrial: setTrial }} />

      <Group title={t("fit.inRoom")}>
        <div className="flex min-h-control items-center justify-between gap-3">
          <Label htmlFor="basic">{t("fit.basic")}</Label>
          <Switch id="basic" checked={basic} onCheckedChange={onBasic} />
        </div>
        {inRoom.length === 0 && <p className="text-sm text-muted-foreground">{t("fit.empty")}</p>}
        <ul className="space-y-1">
          {inRoom.map((i) => (
            <li key={i.id}>
              <button type="button" aria-pressed={i.id === selected} onClick={() => onSelect(i.id === selected ? null : i.id)}
                className={cn(
                  "flex min-h-control w-full items-center justify-between gap-3 rounded-full px-3 py-2 text-left text-sm",
                  "transition-colors duration-[var(--duration-fast)] ease-[var(--ease-standard)]",
                  "focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                  i.id === selected ? "bg-surface-3" : "hover:bg-surface-hover",
                )}>
                <span className="min-w-0 truncate">{i.name}</span>
                <FitBadge result={fits.get(i.id)!} />
              </button>
              {/* The tools of a piece stand below its own row. */}
              {item?.id === i.id && (
                <div ref={card} className="my-2 space-y-3 rounded-2xl bg-surface-2 p-4">
                  <h3 className="text-sm">{t("fit.move", { name: item.name })}</h3>
                  <p className="text-sm text-muted-foreground" aria-live="polite">{fitReason(fits.get(item.id)!, room, units)}</p>
                  <div className="flex flex-wrap gap-2">
                    {moves.map(({ label, icon: Icon, x, y }) => (
                      <Button key={label} variant="outline" size="icon" className="size-control rounded-full" aria-label={label}
                        onClick={() => change((i) => ({ x: +(i.x + x).toFixed(3), y: +(i.y + y).toFixed(3) }))}>
                        <Icon />
                      </Button>
                    ))}
                    <Button variant="outline" className="rounded-full" onClick={() => change((i) => ({ rot: ((i.rot + 90) % 360) as Rotation }))}>
                      <RotateCw />{t("fit.turn")}
                    </Button>
                    <Button variant="destructive" className="rounded-full" onClick={() => { onItems((all) => all.filter((i) => i.id !== item.id)); onSelect(null); }}>
                      <Trash2 />{t("fit.remove")}
                    </Button>
                  </div>
                  <Note>{t("fit.help")}</Note>
                  {(STYLES[item.type] || SOFT.includes(item.type)) && (
                    <Extras>
                      {STYLES[item.type] && (
                        <Extra title={t("fit.style")}>
                          <PictureChoice label={t("fit.style")} value={styleOf(item) ?? null}
                            onChange={(style) => change((i) => {
                              // The back stays where it is, so a smaller model still stands at the wall.
                              const size = styleSize(i.type, style), [fx, fy] = facing(i.rot), by = (size.d - i.d) / 2;
                              return { style, ...size, x: +(i.x + fx * by).toFixed(3), y: +(i.y + fy * by).toFixed(3) };
                            })}
                            options={STYLES[item.type]!.map((style) => ({ value: style, label: t(`style.${style}`), picture: { kind: "item", type: item.type, style, fabric: item.fabric } }))} />
                        </Extra>
                      )}
                      {SOFT.includes(item.type) && !isModel(item.type, item.style) && (
                        <Extra title={t("fit.fabric")}>
                          <Swatches label={t("fit.fabric")} value={item.fabric ?? ""} onChange={(fabric) => change(() => ({ fabric }))}
                            options={FABRICS.map((hex, i) => ({ hex, name: t("design.fabricNumber", { number: i + 1 }) }))} />
                        </Extra>
                      )}
                    </Extras>
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
      </Group>
    </div>
  );
}

function AddForm({ home, level, room, items, fits, units, onItems, onSelect, onDrag, trial, onTrial }: {
  home: Home; level: Level; room: Room; items: Item[]; fits: Map<string, FitResult>; units: Units;
  onItems: (change: (items: Item[]) => Item[]) => void; onSelect: (id: string | null) => void; onDrag: (item: Item) => void;
  trial: string | null; onTrial: (id: string | null) => void;
}) {
  const sizes = (type: ItemType, style?: Style) => {
    const s = styleSize(type, style);
    return { w: toInput(s.w, units), d: toInput(s.d, units), h: toInput(s.h, units) };
  };
  const [type, setType] = useState<ItemType>("sofa");
  const [style, setStyle] = useState<Style | undefined>(STYLES.sofa![0]);
  const [name, setName] = useState("");
  const [size, setSize] = useState(() => sizes("sofa"));
  const [result, setResult] = useState<FitResult | null>(null);
  const [error, setError] = useState("");
  const unit = lengthUnit(units);
  const fields = useFormErrors();
  const tried = items.find((i) => i.id === trial && i.roomId === room.id);
  // A person can move the piece after the check, so the answer follows it.
  const answer = (tried && fits.get(tried.id)) ?? result;
  /** The basic furniture of this room is in the way. Without it, the piece fits. */
  const [swap, setSwap] = useState(false);
  const answerBox = useRef<HTMLDivElement>(null);
  useEffect(() => { if (result) answerBox.current?.scrollIntoView({ block: "nearest" }); }, [result]);

  /** The sizes in the fields, in metres. null when one is wrong. */
  function metres() {
    const s = { w: fromInput(size.w, units), d: fromInput(size.d, units), h: fromInput(size.h, units) };
    return Object.values(s).every((v) => v >= MIN && v <= MAX) ? s : null;
  }
  const create = (kind: ItemType, model: Style | undefined, s: Pick<Item, "w" | "d" | "h">, pose: Pick<Item, "x" | "y" | "rot">): Item => ({
    // Not crypto.randomUUID: it does not exist on a phone that opens the app without HTTPS.
    id: `own-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    type: kind, name: (kind === "custom" && name.trim()) || t(`item.${kind}`), roomId: room.id, ...s, ...pose, added: true, ...(model && { style: model }), fabric: FABRICS[0],
  });
  const drag = (kind: ItemType, model?: Style) =>
    onDrag(create(kind, model, (kind === type && model === style && metres()) || styleSize(kind, model), { x: 0, y: 0, rot: 0 }));

  function check(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!fields.check(event.currentTarget)) return;
    find(false);
  }
  /** Find a place. With `replace`, the basic furniture of this room goes first. */
  function find(replace: boolean) {
    const s = metres();
    if (!s) {
      setResult(null);
      setError(t("fit.wrongSize", { min: length(MIN, units), max: length(MAX, units) }));
      return;
    }
    setError("");
    const own = (i: Item) => i.added || i.roomId !== room.id;
    const others = items.filter((i) => i.id !== tried?.id && (!replace || own(i)));
    const place = (around: Item[]) => findPlace(s, level, room, NO_FLOOR.includes(type) ? [] : around, home.ceiling, MIDDLE.includes(type));
    const found = place(others);
    setResult(found.result);
    setSwap(!found.pose && others.some((i) => !own(i)) && !!place(others.filter(own)).pose);
    const added = found.pose && create(type, style, s, found.pose);
    // A second check replaces the piece of the first one.
    onItems((all) => [...all.filter((i) => i.id !== tried?.id && (!replace || own(i))), ...(added ? [added] : [])]);
    onTrial(added?.id ?? null);
    onSelect(added?.id ?? null);
  }
  function pick(next: ItemType) {
    const first = STYLES[next]?.[0];
    setType(next); setStyle(first); setSize(sizes(next, first)); setResult(null);
    onTrial(null);
  }

  return (
    <form noValidate onSubmit={check} onInput={fields.clear}>
      <Group title={t("fit.title")} text={t("fit.looks")}>
        <div className="space-y-1.5">
          <Label htmlFor="fit-type">{t("fit.type")}</Label>
          <Choice
            id="fit-type"
            value={type}
            onValue={(next) => pick(next as ItemType)}
            options={USER_TYPES.map((k) => ({ value: k, label: t(`item.${k}`) }))}
          />
        </div>
        {type === "custom" && (
          <div className="space-y-1.5">
            <Label htmlFor="fit-name">{t("fit.name")}</Label>
            <Input id="fit-name" className="h-control" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
          </div>
        )}
        <div className="grid grid-cols-3 gap-2">
          {([["w", "fit.width"], ["d", "fit.depth"], ["h", "fit.height"]] as const).map(([key, label]) => (
            <div key={key} className="space-y-1.5">
              <Label htmlFor={`fit-${key}`} className="text-sm">{t(label, { unit })}</Label>
              <Input id={`fit-${key}`} className="h-control" type="number" inputMode="decimal" step="any" required value={size[key]} aria-invalid={!!fields.errors[`fit-${key}`]}
                onChange={(e) => { setSize({ ...size, [key]: e.target.value }); setResult(null); }} />
              <FieldError>{fields.errors[`fit-${key}`]}</FieldError>
            </div>
          ))}
        </div>
        <Button type="submit" className="h-control w-full rounded-full">{t("fit.add")}</Button>
        <div ref={answerBox} aria-live="polite" className="empty:hidden">
          {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
          {answer ? (
            <ResultCard tone={({ fits: "good", tight: "warning", no: "bad" } as const)[answer.fit]} title={t(`fit.${answer.fit}`)}>
              <p className="text-sm">{fitReason(answer, room, units)}</p>
              {tried && (
                <div className="flex flex-wrap gap-2">
                  <Button type="button" variant="secondary" className="h-auto min-h-control rounded-full whitespace-normal"
                    onClick={() => { onTrial(null); onSelect(null); setResult(null); }}>{t("fit.keep")}</Button>
                  <Button type="button" variant="ghost" className="h-control rounded-full"
                    onClick={() => { onItems((all) => all.filter((i) => i.id !== tried.id)); onTrial(null); onSelect(null); setResult(null); }}>{t("fit.remove")}</Button>
                </div>
              )}
              {!tried && swap && (
                <Button type="button" variant="secondary" className="h-auto min-h-control rounded-full whitespace-normal" onClick={() => find(true)}>{t("fit.replace")}</Button>
              )}
            </ResultCard>
          ) : null}
        </div>
        <Extras>
          <Extra title={t("fit.pictures")} text={t("fit.drag")}>
            <PictureChoice label={t("fit.type")} value={type} columns={3} onDrag={(k) => drag(k, k === type ? style : STYLES[k]?.[0])} onChange={pick}
              options={USER_TYPES.map((k) => ({ value: k, label: t(`item.${k}`), picture: { kind: "item", type: k, style: STYLES[k]?.[0] } }))} />
            {STYLES[type] && (
              <div className="space-y-1.5">
                <h4 className="text-sm">{t("fit.style")}</h4>
                <PictureChoice label={t("fit.style")} value={style ?? null} onDrag={(k) => drag(type, k)}
                  onChange={(next) => { setStyle(next); setSize(sizes(type, next)); setResult(null); onTrial(null); }}
                  options={STYLES[type]!.map((k) => ({ value: k, label: t(`style.${k}`), picture: { kind: "item", type, style: k } }))} />
              </div>
            )}
            <Note>{t("fit.credit")}</Note>
          </Extra>
        </Extras>
      </Group>
    </form>
  );
}
