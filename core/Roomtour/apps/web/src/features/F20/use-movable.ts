import { useCallback, useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from "react";

const EDGE = 8;
const STEP = 24;
const KEYS: Record<string, [number, number]> = {
  ArrowLeft: [-STEP, 0],
  ArrowRight: [STEP, 0],
  ArrowUp: [0, -STEP],
  ArrowDown: [0, STEP],
};

const between = (low: number, value: number, high: number) => Math.max(low, Math.min(value, high));

/**
 * Lets a person move a card inside the page: with the mouse from every free part of it, and with a
 * finger or the arrow keys from the handle. The place is not saved, so a refresh puts the card back.
 * `size` is a value that changes when the card gets another size.
 */
export function useMovable(size: unknown) {
  const card = useRef<HTMLDivElement>(null);
  const at = useRef({ x: 0, y: 0 });
  const grip = useRef<{ x: number; y: number } | null>(null);
  const [place, setPlace] = useState({ x: 0, y: 0 });

  /** Moves the card, but never out of the part of the page that a person sees. */
  const moveTo = useCallback((x: number, y: number) => {
    const area = card.current?.parentElement?.parentElement?.getBoundingClientRect();
    // On a phone the card is a bar, which stays where it is.
    if (!card.current || !area || getComputedStyle(card.current).position !== "absolute") return;
    const box = card.current.getBoundingClientRect();
    const [left, top] = [box.left - at.current.x, box.top - at.current.y];
    at.current = {
      x: between(Math.max(area.left, 0) + EDGE - left, x, Math.min(area.right, innerWidth) - EDGE - box.width - left),
      y: between(Math.max(area.top, 0) + EDGE - top, y, Math.min(area.bottom, innerHeight) - EDGE - box.height - top),
    };
    setPlace(at.current);
  }, []);

  // A bigger card or a smaller window must not push it over the edge. A card in its first place stays there.
  useEffect(() => {
    const keep = () => {
      if (at.current.x || at.current.y) moveTo(at.current.x, at.current.y);
    };
    keep();
    addEventListener("resize", keep);
    return () => removeEventListener("resize", keep);
  }, [size, moveTo]);

  const cardProps = {
    ref: card,
    style: { "--card-x": `${place.x}px`, "--card-y": `${place.y}px` } as CSSProperties,
    onPointerDown(event: PointerEvent<HTMLDivElement>) {
      const target = event.target as Element;
      const handle = target.closest("[data-move]");
      // The form opens from this card, so its events come here too.
      if (event.button || !event.currentTarget.contains(target)) return;
      if (!handle && (target.closest("button, a") || event.pointerType === "touch")) return;
      grip.current = { x: event.clientX - at.current.x, y: event.clientY - at.current.y };
      event.currentTarget.setPointerCapture(event.pointerId);
    },
    onPointerMove(event: PointerEvent) {
      if (grip.current) moveTo(event.clientX - grip.current.x, event.clientY - grip.current.y);
    },
    onLostPointerCapture() {
      grip.current = null;
    },
  };

  const handleProps = {
    "data-move": true,
    onKeyDown(event: KeyboardEvent) {
      const step = KEYS[event.key];
      if (!step) return;
      event.preventDefault();
      moveTo(at.current.x + step[0], at.current.y + step[1]);
    },
  };

  return { cardProps, handleProps };
}
