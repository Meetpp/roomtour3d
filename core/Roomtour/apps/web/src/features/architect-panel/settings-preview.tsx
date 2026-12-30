"use client";

import { useEffect, useState } from "react";
import { Banknote, Ruler, Thermometer } from "lucide-react";
import { getRates } from "@/api";
import { length, money } from "../F4-F8/format";
import { temperature } from "../F4-F8/temperature";
import { formatArea, type Settings } from "./settings";

/** The sample room and home, in metres, degrees Celsius and Indian Rupees. */
const ROOM = { wide: 5, deep: 4, high: 2.6 };
const CELSIUS = 24;
const PRICE = 5_000_000;
const HOME_CURRENCY = "INR";

/** A point of the room on the drawing, seen from above at an angle. */
const at = (x: number, y: number, z = 0) =>
  `${(139 + (x - y) * 26).toFixed(1)},${(93 + (x + y) * 15 - z * 30).toFixed(1)}`;
const shape = (...points: string[]) => points.join(" ");
/** The top and the two visible sides of a box on the floor. */
const box = (x: number, y: number, w: number, d: number, h: number) => ({
  top: shape(at(x, y, h), at(x + w, y, h), at(x + w, y + d, h), at(x, y + d, h)),
  front: shape(at(x, y + d), at(x + w, y + d), at(x + w, y + d, h), at(x, y + d, h)),
  side: shape(at(x + w, y), at(x + w, y + d), at(x + w, y + d, h), at(x + w, y, h)),
});
const FURNITURE = [box(0.3, 0.3, 2.6, 0.9, 0.5), box(0.9, 1.9, 1.3, 0.8, 0.3), box(4.1, 0.4, 0.6, 1.4, 0.9)];

function Room({ wide, deep }: { wide: string; deep: string }) {
  const { wide: w, deep: d, high: h } = ROOM;
  const [wideX, wideY] = at(w / 2, d + 1).split(",");
  const [deepX, deepY] = at(w + 1, d / 2).split(",");
  return (
    <svg viewBox="0 0 300 250" role="img" aria-label={`A sample room, ${wide} by ${deep}`} className="mx-auto w-full max-w-xs">
      <polygon points={shape(at(0, 0), at(w, 0), at(w, d), at(0, d))} className="fill-surface-3 stroke-border-strong" />
      <polygon points={shape(at(0, 0), at(w, 0), at(w, 0, h), at(0, 0, h))} className="fill-surface-2 stroke-border-strong" />
      <polygon points={shape(at(0, 0), at(0, d), at(0, d, h), at(0, 0, h))} className="fill-surface-1 stroke-border-strong" />
      <polygon points={shape(at(3, 0, 0.9), at(4.4, 0, 0.9), at(4.4, 0, 2.1), at(3, 0, 2.1))} className="fill-accent-muted stroke-accent" />
      <polygon points={shape(at(0, 2.3), at(0, 3.2), at(0, 3.2, 2.1), at(0, 2.3, 2.1))} className="fill-surface-3 stroke-border-strong" />
      {FURNITURE.map(({ top, front, side }) => (
        <g key={top} className="stroke-border-strong">
          <polygon points={side} className="fill-surface-1" />
          <polygon points={front} className="fill-surface-1" />
          <polygon points={top} className="fill-surface-2" />
        </g>
      ))}
      <g className="fill-foreground text-sm font-medium" textAnchor="middle">
        <text x={wideX} y={wideY}>{wide}</text>
        <text x={deepX} y={deepY}>{deep}</text>
      </g>
    </svg>
  );
}

/** What the choices do, before the person saves them. */
export function SettingsPreview({ currency, unit }: Pick<Settings, "currency" | "unit">) {
  const [rates, setRates] = useState<Record<string, number> | null>(null);
  const [failed, setFailed] = useState(false);
  const other = currency !== "" && currency !== HOME_CURRENCY;

  useEffect(() => {
    if (!other || rates || failed) return;
    let current = true;
    getRates(HOME_CURRENCY).then(
      (answer) => current && setRates(answer.data.rates),
      () => current && setFailed(true),
    );
    return () => {
      current = false;
    };
  }, [other, rates, failed]);

  const units = unit === "ft" ? "imperial" : "metric";
  const rate = other ? rates?.[currency] : 1;
  const price = rate
    ? money(PRICE * rate, other ? currency : HOME_CURRENCY)
    : failed || rates ? "No exchange rate now" : "Loading…";
  const facts = [
    { icon: Ruler, label: "Room size", value: formatArea(ROOM.wide * ROOM.deep, unit) },
    { icon: Thermometer, label: "Inside", value: temperature(CELSIUS, units) },
    { icon: Banknote, label: "Home price", value: price },
  ];

  return (
    <section className="panel p-5" aria-label="Preview">
      <h2 className="text-xl">Preview</h2>
      <p className="mt-1 text-sm text-muted-foreground">Sample home. It changes with your choices.</p>
      <Room wide={length(ROOM.wide, units)} deep={length(ROOM.deep, units)} />
      <dl className="divide-y divide-border" aria-live="polite">
        {facts.map(({ icon: Icon, label, value }) => (
          <div key={label} className="flex items-center gap-3 py-3">
            <Icon aria-hidden className="size-4 text-muted-foreground" />
            <dt className="flex-1 text-sm text-muted-foreground">{label}</dt>
            <dd className="font-medium tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
