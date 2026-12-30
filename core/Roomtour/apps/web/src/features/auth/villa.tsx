"use client";

import { useEffect, useRef, useState } from "react";
import { en } from "@/i18n/en";
import { cn } from "@/lib/utils";
import styles from "./villa.module.css";

/**
 * The house beside a sign-in form: the villa of the landing page as a small model in plain CSS.
 * No 3D library and no picture, so these pages stay light. It is decoration: a screen reader skips it.
 *
 * It tells what Room Tour 3D does: a floor plan becomes a home. What it does with the form is in villa.module.css:
 * it is a flat plan at first, it rises and lights up when the email is right, and the password puts the roof on.
 * A page with no email to type shows the finished house.
 */

// One metre is 26 px. x goes east, y goes south, z goes up.
const M = 26;
const W = 12 * M;
const D = 10 * M;
const GROUND = 64;
const SLAB = 8;
const UPPER = 64;
const FLOOR = GROUND + SLAB;
const TOP = FLOOR + UPPER;

type Part = { look: string; w: number; h: number; at: string };

const place = (x: number, y: number, z: number) => `translate3d(${x}px,${y}px,${z}px)`;
const flat = (look: string, x: number, y: number, w: number, d: number, z = 0): Part => ({ look, w, h: d, at: place(x, y, z) });
/** A wall that looks south. */
const south = (look: string, x: number, y: number, w: number, h: number, z = 0): Part => ({
  look, w, h, at: `${place(x, y, z)} rotateX(90deg)`,
});
/** A wall that looks east. */
const east = (look: string, x: number, y: number, d: number, h: number, z = 0): Part => ({
  look, w: d, h, at: `${place(x, y, z)} rotateZ(90deg) rotateX(90deg)`,
});
/** A block. The eye only sees its top, its south side and its east side. */
const block = (look: string, x: number, y: number, w: number, d: number, h: number, z = 0): Part[] => [
  flat(`${look} top`, x, y, w, d, z + h),
  south(`${look} south`, x, y + d, w, h, z),
  east(`${look} east`, x + w, y, d, h, z),
];
/** Furniture on the upper floor, in metres. */
const item = (look: string, x: number, y: number, w: number, d: number, h: number) =>
  block(look, x * M, y * M, w * M, d * M, h * M, FLOOR + 1);

const SITE = [
  flat("shade", -190, -170, W + 380, D + 400, -14),
];

const GROUND_FLOOR = [
  south("stone south", 0, D, W, GROUND),
  east("stone east", W, 0, D, GROUND),
  south("window four lamp", 20, D + 1, 148, 54, 2),
  south("hall", 188, D + 0.6, 28, 54, 2),
  south("window two lamp", 232, D + 1, 64, 54, 2),
  south("light", 178, D + 1.2, 3, 26, 22),
  south("light", 222, D + 1.2, 3, 26, 22),
  east("window lamp", W + 1, 172, 36, 38, 18),
];

const ROOMS = [
  { id: "main-bedroom", x: 0, y: 5, w: 5.5, d: 5 },
  { id: "bedroom-3", x: 8, y: 4, w: 4, d: 6 },
  { id: "lounge", x: 4.5, y: 0, w: 3.5, d: 5 },
  { id: "bedroom-2", x: 0, y: 0, w: 4.5, d: 5 },
];

/** The names on the plan, at the middle of each room, in metres. */
const NAMES = [
  { name: en.auth.plan.bedroom2, x: 2.25, y: 2.5 },
  { name: en.auth.plan.lounge, x: 6.25, y: 2.5 },
  { name: en.auth.plan.bath, x: 10, y: 2 },
  { name: en.auth.plan.mainBedroom, x: 2.75, y: 7.5 },
  { name: en.auth.plan.hall, x: 6.75, y: 8.1 },
  { name: en.auth.plan.bedroom3, x: 10, y: 7 },
];

const UPPER_FLOOR = [
  ...item("linen", 0.5, 5.6, 2.2, 2.6, 0.45),
  ...item("walnut", 0.3, 5.6, 0.2, 2.6, 1),
  ...item("pillow", 0.55, 5.8, 0.6, 0.9, 0.6),
  ...item("pillow", 0.55, 7, 0.6, 0.9, 0.6),
  ...item("linen", 0.5, 1.2, 1.9, 2.4, 0.45),
  ...item("walnut", 0.3, 1.2, 0.2, 2.4, 1),
  ...item("pillow", 0.55, 1.4, 0.6, 0.8, 0.6),
  ...item("pillow", 0.55, 2.5, 0.6, 0.8, 0.6),
  ...item("sofa", 4.9, 0.5, 2.5, 0.9, 0.45),
  ...item("sofa", 4.9, 0.35, 2.5, 0.25, 0.85),
  ...item("linen", 9.2, 5, 2.2, 2.2, 0.45),
  ...item("walnut", 9.2, 4.75, 2.2, 0.2, 1),
  ...item("pillow", 9.35, 5.05, 0.8, 0.5, 0.6),
  ...item("pillow", 10.4, 5.05, 0.8, 0.5, 0.6),
  // The outside walls at the back, then the walls between the rooms.
  south("wall glass", 0, 0, W, UPPER, FLOOR),
  east("wall glass", 0, 0, D, UPPER, FLOOR),
  south("inside", 0, 5 * M, 8 * M, UPPER, FLOOR),
  east("inside", 4.5 * M, 0, 5 * M, UPPER, FLOOR),
  east("inside", 5.5 * M, 5 * M, 5 * M, UPPER, FLOOR),
  east("inside", 8 * M, 0, D, UPPER, FLOOR),
  south("inside", 8 * M, 4 * M, 4 * M, UPPER, FLOOR),
  // The front and the east side.
  south("window four", 0, D, 5.5 * M, UPPER, FLOOR),
  south("wall glass south", 5.5 * M, D, 2.5 * M, UPPER, FLOOR),
  south("oak glass", 8 * M, D, 4 * M, UPPER, FLOOR),
  south("window two", 8.6 * M, D + 1, 2.8 * M, UPPER - 10, FLOOR + 3),
  east("oak glass east", W, 4.4 * M, D - 4.4 * M, UPPER, FLOOR),
  east("wall glass east", W, 0, 4.4 * M, UPPER, FLOOR),
  east("window", W + 1, 6.2 * M, 1.7 * M, 36, FLOOR + 16),
  // The frame of the balcony.
  ...block("plaster", -4, D + 4, 5.5 * M + 8, 40, SLAB, GROUND),
  east("plaster east", 5.5 * M + 4, D, 44, UPPER, FLOOR),
  east("plaster south", -4, D, 44, UPPER, FLOOR),
  ...block("plaster", -4, D, 5.5 * M + 8, 44, SLAB, TOP),
  south("rail", 0, D + 42, 5.5 * M, 24, FLOOR),
];

const ROOF = [
  ...block("slab", -4, -4, W + 8, D + 4, SLAB, TOP),
  ...[0, 1, 2, 3].map((i) => flat("solar", 60 + i * 36, 50, 32, 66, TOP + 10)),
  ...block("unit", 226, 60, 50, 34, 14, TOP + 9),
];

const css = (look: string) => look.split(" ").map((name) => styles[name]);

function Parts({ of }: { of: Part[] }) {
  return of.map(({ look, w, h, at }, index) => (
    <i key={index} className={cn(css(look))} style={{ width: w, height: h, transform: at }} />
  ));
}

/** The sheet that the house rises from. One unit of the drawing is one metre. */
function Plan() {
  return (
    <svg className={styles.plan} viewBox="-2.5 -2.7 17 16.2">
      {/* The size lines, outside the walls. */}
      <path className={styles.thin} d="M0-1.2H12M0-1.5V-.9M4.5-1.5V-.9M8-1.5V-.9M12-1.5V-.9M-1.2 0V10M-1.5 0H-.9M-1.5 5H-.9M-1.5 10H-.9" />
      <text x={6} y={-1.6}>12 m</text>
      <text x={-5} y={-1.6} transform="rotate(-90)">10 m</text>
      {/* The balcony, the windows and the swing of each door. */}
      <path className={styles.thin} d="M0 10V11.6H5.5V10M4.5 3.9A.9.9 0 0 1 5.4 4.8M5.5 6A.9.9 0 0 1 6.4 6.9M8 5A.9.9 0 0 0 7.1 5.9M8 2.6A.9.9 0 0 0 7.1 3.5M7.2 10A.9.9 0 0 1 6.3 9.1" />
      <path
        className={styles.walls}
        d="M0 0H12V10H7.2M6.3 10H0V0M0 5H5.4M6.4 5H8M4.5 0V3.9M5.5 5V6M5.5 6.9V10M8 0V2.6M8 3.5V5M8 5.9V10M8 4H12"
      />
      {NAMES.map(({ name, x, y }) => (
        <text key={name} x={x} y={y}>
          {name}
        </text>
      ))}
    </svg>
  );
}

export function Villa() {
  const stage = useRef<HTMLDivElement>(null);
  const world = useRef<HTMLDivElement>(null);
  const [picked, setPicked] = useState("");

  // The house turns a little with the mouse, and follows a drag. No React state: it is only a style.
  useEffect(() => {
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)");
    let start: number | null = null;
    let from = 0;
    let now = 0;
    function turn(z: number, x: number) {
      now = Math.max(-34, Math.min(34, z));
      world.current?.style.setProperty("--turn", `${now.toFixed(1)}deg`);
      world.current?.style.setProperty("--tilt", `${x.toFixed(1)}deg`);
    }
    function move(event: PointerEvent) {
      if (start !== null) return turn(from + (event.clientX - start) * 0.25, 0);
      if (calm.matches || event.pointerType !== "mouse") return;
      turn((event.clientX / window.innerWidth - 0.5) * 22, (0.5 - event.clientY / window.innerHeight) * 9);
    }
    function down(event: PointerEvent) {
      start = event.clientX;
      from = now;
    }
    const up = () => {
      start = null;
    };
    const area = stage.current;
    area?.addEventListener("pointerdown", down);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
    return () => {
      area?.removeEventListener("pointerdown", down);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
    };
  }, []);

  return (
    <div aria-hidden className={styles.scene}>
      <div className={styles.sky} />
      <div ref={stage} className={styles.stage}>
        <div ref={world} className={styles.world}>
          <Parts of={SITE} />
          <Plan />
          <Parts of={[flat("contact", -46, -40, W + 92, D + 118, 0.4)]} />
          <div className={styles.ground}>
            <Parts of={GROUND_FLOOR} />
            <i className={cn(styles.oak, styles.door)} />
          </div>
          <div className={styles.ride}>
            <div className={styles.upper}>
              <Parts of={block("plaster", -4, -4, W + 8, D + 8, SLAB, GROUND)} />
              <Parts of={[flat("floor", 0, 0, W, D, FLOOR + 0.5)]} />
              {ROOMS.map(({ id, x, y, w, d }, index) => (
                <i
                  key={id}
                  className={cn(styles.room, picked === id && styles.picked)}
                  style={{
                    width: w * M - 4,
                    height: d * M - 4,
                    transform: place(x * M + 2, y * M + 2, FLOOR + 1),
                    transitionDelay: `calc(var(--duration-instant) * ${index})`,
                  }}
                  onClick={() => setPicked((old) => (old === id ? "" : id))}
                />
              ))}
              <Parts of={UPPER_FLOOR} />
            </div>
            <div className={styles.lift}>
              <div className={styles.roof}>
                <Parts of={ROOF} />
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/** The class of the whole screen: the house follows the form inside it. */
export const villaScreen = ({ done }: { done: boolean }) =>
  cn(styles.screen, done && styles.done);
