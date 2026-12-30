"use client";

import { useRef, useState, type PointerEvent } from "react";

/** How far the knob moves from the middle, in pixels. */
const REACH = 36;

/** A round stick to walk with a thumb. `onPush` gets -1 to 1; y is forward. */
export function Joystick({ onPush }: { onPush: (x: number, y: number) => void }) {
  const [knob, setKnob] = useState({ x: 0, y: 0 });
  const pointer = useRef<number | null>(null);

  function push(event: PointerEvent<HTMLButtonElement>) {
    if (pointer.current !== event.pointerId) return;
    const box = event.currentTarget.getBoundingClientRect();
    const x = event.clientX - box.left - box.width / 2;
    const y = event.clientY - box.top - box.height / 2;
    const scale = Math.min(1, REACH / Math.max(Math.hypot(x, y), 1));
    setKnob({ x: x * scale, y: y * scale });
    onPush((x * scale) / REACH, (-y * scale) / REACH);
  }

  function release(event: PointerEvent) {
    if (pointer.current !== event.pointerId) return;
    pointer.current = null;
    setKnob({ x: 0, y: 0 });
    onPush(0, 0);
  }

  return (
    <button
      type="button"
      aria-label="Joystick. Hold it and move your finger to walk. On a keyboard, use W, A, S and D."
      onPointerDown={(event) => {
        if (pointer.current !== null) return;
        pointer.current = event.pointerId;
        event.currentTarget.setPointerCapture(event.pointerId);
        push(event);
      }}
      onPointerMove={push}
      onPointerUp={release}
      onPointerCancel={release}
      onLostPointerCapture={release}
      onContextMenu={(event) => event.preventDefault()}
      className="grid size-28 touch-none place-items-center rounded-full border border-border-strong bg-surface-2/80 select-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
    >
      <span
        aria-hidden
        className="size-12 rounded-full bg-foreground shadow-float"
        style={{ transform: `translate(${knob.x}px, ${knob.y}px)` }}
      />
    </button>
  );
}
