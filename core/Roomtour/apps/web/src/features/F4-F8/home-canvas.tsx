"use client";

import { Camera } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode, type Ref, useImperativeHandle } from "react";
import { t } from "@/messages";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { Spinner } from "@/components/ui/spinner";
import { usePrefersReducedMotion } from "../plan-to-home/parts/three/use-tokens";
import { homeCentre, type Side } from "./home";
import { giveWay, spreadLabels, type LabelBox } from "./labels";
import { HomeView, type SceneEvents, type SceneInput } from "./scene";

export type CanvasHandle = { reset: () => void; above: (roomId: string) => void; face: (roomId: string, side: Side) => void; faceSun: HomeView["faceSun"]; follow: HomeView["follow"]; floorAt: HomeView["floorAt"]; stand: HomeView["stand"]; picture: () => HTMLCanvasElement | null; walk: Pick<HomeView, "press" | "release" | "push" | "halt"> };

/** The 3D view with a label on each room. `labels` has the same keys as the labels of the scene. */
export function HomeCanvas({
  input, events, labels, spin = false, photos = true, ref, compassAt = "bottom-12",
}: {
  input: SceneInput;
  events: Omit<SceneEvents, "onLabels" | "onPhoto" | "onPhotoOffer" | "onCompass">;
  labels: Record<string, ReactNode>;
  /** The home turns by itself. Only when the person turns it on. */
  spin?: boolean;
  /** False: a room stays the live view, and the device makes no photo of it. */
  photos?: boolean;
  ref: Ref<CanvasHandle>;
  /** Where the compass is, for a view with other controls in that corner. */
  compassAt?: string;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const photo = useRef<HTMLCanvasElement>(null);
  const compass = useRef<SVGPathElement>(null);
  const [busy, setBusy] = useState(false);
  const [offer, setOffer] = useState(false);
  const view = useRef<HomeView | null>(null);
  const spots = useRef(new Map<string, HTMLDivElement>());
  /** The size of each label. To ask the browser for it at each frame is slow. */
  const sizes = useRef(new Map<Element, { w: number; h: number }>());
  const latest = useRef(events);
  const reduced = usePrefersReducedMotion();
  const [no3d, setNo3d] = useState(false);

  useEffect(() => {
    latest.current = events;
    // The text of a label can be a new one.
    sizes.current.clear();
  });

  useEffect(() => {
    const known = sizes.current;
    // For example when the font arrives.
    const watcher = new ResizeObserver((changes) => changes.forEach(({ target }) => known.delete(target)));
    const sizeOf = (element: HTMLElement) => {
      let size = known.get(element);
      if (!size) {
        known.set(element, size = { w: element.offsetWidth, h: element.offsetHeight });
        watcher.observe(element);
      }
      return size;
    };
    try {
      view.current = new HomeView(canvas.current!, photo.current, {
        onPhoto: setBusy,
        onPhotoOffer: setOffer,
        onSelectItem: (id) => latest.current.onSelectItem(id),
        onMoveItem: (id, x, y) => latest.current.onMoveItem(id, x, y),
        onDropItem: () => latest.current.onDropItem?.(),
        onPickWall: (key) => latest.current.onPickWall(key),
        onEnter: (id) => latest.current.onEnter(id),
        onTapRoom: (id) => latest.current.onTapRoom(id),
        onPose: (pose) => latest.current.onPose?.(pose),
        onView: (at) => latest.current.onView?.(at),
        onCompass: (degrees) => { if (compass.current) compass.current.style.transform = `rotate(${degrees}deg)`; },
        onLabels: (positions) => {
          const visible: (LabelBox & { partly: boolean; element: HTMLElement })[] = [];
          for (const [key, element] of spots.current) {
            const p = positions.get(key);
            if (p?.visible) visible.push({ element, partly: p.partly, x: p.x, y: p.y, ...sizeOf(element) });
          }
          // First all sizes, then all changes. The other order makes the browser do its layout again for each label.
          const shown = giveWay(visible), hidden = new Set<HTMLElement>(spots.current.values());
          spreadLabels(shown).forEach((y, i) => {
            // Too far from its room, a label is wrong.
            if (y - shown[i].y > shown[i].h / 2) return;
            hidden.delete(shown[i].element);
            shown[i].element.style.visibility = "visible";
            shown[i].element.style.transform = `translate(${shown[i].x}px, ${y}px) translate(-50%, -50%)`;
          });
          hidden.forEach((element) => { element.style.visibility = "hidden"; });
        },
      });
    } catch {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- WebGL is known only after a try
      setNo3d(true);
    }
    return () => {
      watcher.disconnect();
      view.current?.dispose();
      view.current = null;
    };
  }, []);

  useEffect(() => {
    view.current?.update(input);
  });
  useEffect(() => { view.current?.spin(spin && !reduced); }, [spin, reduced]);

  useImperativeHandle(ref, () => ({
    reset: () => view.current?.resetCamera(),
    above: (roomId) => view.current?.above(roomId),
    face: (roomId, side) => view.current?.face(roomId, side),
    faceSun: (roomId, side, sun) => view.current?.faceSun(roomId, side, sun),
    follow: (at) => view.current?.follow(at),
    floorAt: (at) => view.current?.floorAt(at) ?? null,
    stand: (at) => view.current?.stand(at),
    picture: () => view.current?.picture() ?? null,
    walk: {
      press: (code) => view.current?.press(code),
      release: (code) => view.current?.release(code),
      push: (x, y) => view.current?.push(x, y),
      halt: () => view.current?.halt(),
    },
  }));

  if (no3d) return <Plan2d input={input} />;

  return (
    <div className="@container absolute inset-0 overflow-hidden">
      <canvas ref={canvas} className="block size-full touch-none" role="img" aria-label={t("view.canvas")} />
      {/* The photo of the room lies over the live view. */}
      {photos && <canvas ref={photo} aria-hidden className="pointer-events-none absolute inset-0 size-full opacity-0 transition-opacity duration-slower ease-standard" />}
      {busy && (
        <p role="status" className="pointer-events-none absolute bottom-3 left-3 flex items-center gap-2 rounded-full bg-background/70 px-3 py-1 text-sm whitespace-nowrap sm:left-1/2 sm:-translate-x-1/2">
          <Spinner aria-hidden className="size-3" />{t("view.photo")}
        </p>
      )}
      {/* A slow device takes a photo only when a person asks for it. The button is above the help text. */}
      {offer && !busy && (
        <Button variant="secondary" className="absolute bottom-26 left-1/2 z-10 h-control -translate-x-1/2 rounded-full pointer-events-auto" onPointerDown={(e) => e.stopPropagation()} onClick={() => view.current?.makePhoto()}>
          <Camera />{t("view.makePhoto")}
        </Button>
      )}
      <div role="img" aria-label={t("view.compass")} title={t("view.compass")}
        className={cn("absolute right-3 size-control rounded-full bg-surface-2/75 shadow-raised backdrop-blur-sm", compassAt)}>
        <svg viewBox="0 0 40 40" className="size-full" aria-hidden>
          <path ref={compass} d="M20 1 L26 10 H14 Z" className="origin-center fill-accent" />
          <text x="20" y="25" textAnchor="middle" fontSize="14" className="fill-foreground font-medium">{t("view.north")}</text>
        </svg>
      </div>
      {Object.entries(labels).map(([key, label]) => (
        <div
          key={key}
          ref={(element) => {
            if (element) spots.current.set(key, element);
            else spots.current.delete(key);
          }}
          className="pointer-events-none invisible absolute top-0 left-0 text-center"
        >
          {label}
        </div>
      ))}
    </div>
  );
}

function Plan2d({ input }: { input: SceneInput }) {
  const level = input.levels[input.levelIndex];
  const c = homeCentre(level);
  return (
    <div className="absolute inset-0 flex flex-col gap-4 overflow-auto p-4 pt-16">
      <Alert>
        <AlertDescription>{t("view.no3d")}</AlertDescription>
      </Alert>
      <svg viewBox={`-0.2 -0.2 ${c.w + 0.4} ${c.d + 0.4}`} className="min-h-0 flex-1" aria-hidden>
        {level.rooms.map((r) => (
          <g key={r.id}>
            <rect x={r.x} y={r.y} width={r.w} height={r.d} className="fill-surface-2 stroke-foreground" strokeWidth={0.06} />
            <text x={r.x + r.w / 2} y={r.y + r.d / 2} textAnchor="middle" fontSize={0.32} className="fill-foreground">{r.name}</text>
          </g>
        ))}
      </svg>
    </div>
  );
}
