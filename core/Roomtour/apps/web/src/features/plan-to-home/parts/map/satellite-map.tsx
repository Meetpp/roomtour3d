"use client";

import "mapbox-gl/dist/mapbox-gl.css";
import { useEffect, useImperativeHandle, useRef, useState, type Ref } from "react";
import { createPortal } from "react-dom";
import mapboxgl, { type ErrorEvent, type Map as MapView, type Marker } from "mapbox-gl";
import { LocateFixed, MapPin, Minus, Plus, RotateCw } from "lucide-react";
import { MAPBOX_TOKEN, type MapPlace } from "@/api";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { moveBy, zoomFor, type Point } from "../../plan-on-map";
import type { Home } from "../../sample";
import type { SunPoint } from "../three/building";
import { useHomeModel } from "../three/home-model";
import { usePrefersReducedMotion, useTokens } from "../three/use-tokens";
import { createBuildingLayer, type Shape } from "./building-layer";

/** Satellite photos with the names of the streets and places on top. */
const STYLE = "mapbox://styles/mapbox/satellite-streets-v12";
/** Roads, plots and buildings, drawn. For when Mapbox refuses the photos: without them the ground is black. */
const DRAWN = "mapbox://styles/mapbox/streets-v12";
/** Mapbox refused the photos on this page. The next map then does not ask again. A reload does. */
let refused = false;
/** Before the building has a place: all of India. */
const START = { center: [79, 22] as [number, number], zoom: 3.5 };
const PITCH = 55;
/** From here a person can see the single plots. */
const STREET = 15;
const KEYS_REST_MS = 600;
/** The buildings of the area, as simple blocks. */
const AREA = "area-buildings";
/** Degrees in one second, when the view turns by itself. */
const SPIN = 5;
const STEPS: Record<string, [east: number, north: number]> = {
  ArrowUp: [0, 1], ArrowDown: [0, -1], ArrowLeft: [-1, 0], ArrowRight: [1, 0],
};

export type MapHandle = {
  goTo: (place: MapPlace) => void;
  /** Puts the building in the middle of the map. False: the map is too far away to aim. */
  putHere: () => boolean;
};

type Props = {
  ref: Ref<MapHandle>;
  home: Home;
  shape: Shape;
  point: Point | null;
  northDeg: number;
  disabled: boolean;
  sun?: SunPoint;
  /** The view turns around the building by itself. */
  spin?: boolean;
  onPoint: (point: Point) => void;
};

/** Load it with `ssr: false`: Mapbox and Three.js are large and need a browser. */
export default function SatelliteMap(props: Props) {
  const [attempt, setAttempt] = useState(0);
  const [drawn, setDrawn] = useState(refused);
  const [from, setFrom] = useState<View>();
  const noPhotos = (view: View) => {
    refused = true;
    setFrom(view);
    setDrawn(true);
  };
  return <Canvas key={`${attempt} ${drawn}`} drawn={drawn} from={from} onNoPhotos={noPhotos} onRetry={() => setAttempt((n) => n + 1)} {...props} />;
}

/** What the map shows, so the next map can start there. */
type View = Pick<mapboxgl.MapOptions, "center" | "zoom" | "pitch" | "bearing">;
type CanvasProps = Props & { drawn: boolean; from?: View; onNoPhotos: (view: View) => void; onRetry: () => void };

function Canvas({ ref, home, shape, point, northDeg, disabled, sun, spin = false, onPoint, drawn, from, onNoPhotos, onRetry }: CanvasProps) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<MapView | null>(null);
  const marker = useRef<Marker | null>(null);
  const keys = useRef<number | null>(null);
  const [building] = useState(() => createBuildingLayer("plan-building"));
  const [pin] = useState(() => document.createElement("div"));
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading");
  const tokens = useTokens();
  const model = useHomeModel(home);
  const reduced = usePrefersReducedMotion();
  // The building and the streets around it. Closer than 19, most photos are not sharp.
  const tall = shape.kind === "building" ? shape.levels * model.height : 0;
  const close = Math.min(19, Math.max(16, 20.3 - Math.log2(Math.max(model.radius * 2, tall, 8) / 8)));

  const put = (at: Point) => {
    marker.current?.setLngLat([at.lon, at.lat]);
    building.place(at, northDeg);
    onPoint(at);
  };

  /** The keys move the building at once. One save follows when the person stops. */
  const saveKeys = () => {
    if (keys.current === null || !marker.current) return;
    window.clearTimeout(keys.current);
    keys.current = null;
    const { lat, lng } = marker.current.getLngLat();
    onPoint({ lat, lon: lng });
  };

  // The map lives longer than one render, so its events read the newest values here.
  const now = useRef({ put, saveKeys, northDeg, disabled, point });
  useEffect(() => {
    now.current = { put, saveKeys, northDeg, disabled, point };
  });

  useImperativeHandle(ref, () => ({
    goTo({ lat, lon, kind, box: area }) {
      if (area) map.current?.fitBounds(area, { padding: 24, maxZoom: 18, duration: 0 });
      else map.current?.jumpTo({ center: [lon, lat], zoom: zoomFor(kind) });
    },
    putHere() {
      const view = map.current;
      if (!view || view.getZoom() < STREET) return false;
      const { lat, lng } = view.getCenter().wrap();
      put({ lat, lon: lng });
      return true;
    },
  }));

  useEffect(() => {
    if (!box.current) return;
    let view: MapView;
    try {
      view = new mapboxgl.Map({
        accessToken: MAPBOX_TOKEN,
        container: box.current,
        style: drawn ? DRAWN : STYLE,
        ...START,
        ...(point && { center: [point.lon, point.lat] as [number, number], zoom: close, pitch: PITCH }),
        ...from,
        maxZoom: 21,
        maxPitch: 75,
        antialias: true,
      });
    } catch {
      // No WebGL on this device.
      queueMicrotask(() => setState("failed"));
      return;
    }
    map.current = view;
    const pinMarker = new mapboxgl.Marker({ element: pin, anchor: "bottom" });
    marker.current = pinMarker;
    const pinPoint = () => {
      const { lat, lng } = pinMarker.getLngLat().wrap();
      return { lat, lon: lng };
    };
    pinMarker.on("drag", () => building.place(pinPoint(), now.current.northDeg));
    pinMarker.on("dragend", () => now.current.put(pinPoint()));

    let started = false;
    view.on("load", () => {
      started = true;
      // The blocks of the street map would hide this building. The layer below has its own.
      if (view.getLayer("building-extrusion")) view.removeLayer("building-extrusion");
      // Before the blocks of the area, so it shows through a tower that stands in front.
      view.addLayer(building.layer);
      if (shape.kind === "building") {
        view.addLayer({
          id: AREA, type: "fill-extrusion", source: "composite", "source-layer": "building", minzoom: 14,
          paint: {
            "fill-extrusion-color": tokens["--mat-wall-shaded"],
            "fill-extrusion-height": ["get", "height"],
            "fill-extrusion-base": ["get", "min_height"],
            "fill-extrusion-opacity": 0.4,
          },
        });
      }
      // A dialog grows while it opens, and the map can measure it too early.
      view.resize();
      setState("ready");
    });
    // The first place needs one click. After that only the pin moves the building, so a click is never a mistake.
    view.on("click", (event) => {
      if (now.current.disabled || now.current.point) return;
      if (view.getZoom() < STREET) return void view.jumpTo({ center: event.lngLat, zoom: Math.min(view.getZoom() + 4, STREET + 1) });
      const { lat, lng } = event.lngLat.wrap();
      now.current.put({ lat, lon: lng });
    });
    // One missing photo is no problem. A map that never starts, or a refused key, is one.
    view.on("error", ({ error }: ErrorEvent) => {
      const { status, url = "" } = error as Error & { status?: number; url?: string };
      // The limit of the account for photos. The street map often still works.
      if (!drawn && status === 429 && url.includes("mapbox.satellite")) {
        return onNoPhotos({ center: view.getCenter(), zoom: view.getZoom(), pitch: view.getPitch(), bearing: view.getBearing() });
      }
      if (!started || status === 401 || status === 403) setState("failed");
    });
    const watch = new ResizeObserver(() => view.resize());
    watch.observe(box.current);

    return () => {
      watch.disconnect();
      if (keys.current !== null) window.clearTimeout(keys.current);
      view.remove();
      map.current = null;
      marker.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once: the effects below bring the changes
  }, []);

  const lat = point?.lat;
  const lon = point?.lon;
  useEffect(() => {
    const view = map.current;
    if (!view || !marker.current) return;
    if (lat === undefined || lon === undefined) {
      marker.current.remove();
      return;
    }
    // The keys still move the building, so an older save must not pull it back.
    if (keys.current !== null) return;
    marker.current.setLngLat([lon, lat]).addTo(view);
  }, [lat, lon]);

  useEffect(() => {
    marker.current?.setDraggable(!disabled);
  }, [disabled, lat]);

  useEffect(() => {
    if (keys.current === null) building.place(lat === undefined || lon === undefined ? null : { lat, lon }, northDeg);
  }, [building, state, lat, lon, northDeg]);

  useEffect(() => {
    if (state === "ready") building.draw(home, model, shape, tokens);
  }, [building, state, home, model, shape, tokens]);

  // The buildings of the area keep out of the plot, or an old one hides this building.
  const plot = model.radius + 3;
  useEffect(() => {
    const view = map.current;
    if (state !== "ready" || !view?.getLayer(AREA)) return;
    view.setPaintProperty(AREA, "fill-extrusion-color", tokens["--mat-wall-shaded"]);
    view.setFilter(AREA, ["all", ["==", ["get", "extrude"], "true"],
      ...(lat === undefined || lon === undefined ? [] : [[">", ["distance", { type: "Point", coordinates: [lon, lat] }], plot]])] as mapboxgl.FilterSpecification);
  }, [state, lat, lon, plot, tokens]);

  useEffect(() => {
    if (state !== "ready" || !sun) return;
    building.light(sun);
    // In the light of the map, 0 is above and 90 is on the horizon.
    map.current?.setLight({ anchor: "map", position: [1.5, (sun.azimuth + 360) % 360, 90 - Math.max(5, sun.altitude)], intensity: 0.45 });
  }, [building, state, sun]);

  useEffect(() => {
    if (state !== "ready" || !spin || reduced) return;
    let frame = 0, last = performance.now();
    const turn = (at: number) => {
      const view = map.current;
      // A person who moves the map goes first.
      if (view && !view.isMoving()) view.setBearing(view.getBearing() + (SPIN * Math.min(at - last, 100)) / 1000);
      last = at;
      frame = requestAnimationFrame(turn);
    };
    frame = requestAnimationFrame(turn);
    return () => cancelAnimationFrame(frame);
  }, [state, spin, reduced]);

  const show = () => point && map.current?.jumpTo({ center: [point.lon, point.lat], zoom: close, pitch: PITCH });

  function onKey(event: React.KeyboardEvent) {
    const step = STEPS[event.key];
    if (!step || !marker.current || disabled) return;
    event.preventDefault();
    event.stopPropagation();
    const from = marker.current.getLngLat();
    const next = moveBy({ lat: from.lat, lon: from.lng }, ...step);
    marker.current.setLngLat([next.lon, next.lat]);
    building.place(next, northDeg);
    if (keys.current !== null) window.clearTimeout(keys.current);
    keys.current = window.setTimeout(() => now.current.saveKeys(), KEYS_REST_MS);
  }

  if (state === "failed") {
    return (
      <div className="grid size-full place-items-center p-6">
        <Alert variant="destructive" className="max-w-sm">
          <AlertDescription className="space-y-2">
            <p>The satellite map did not open. Check your connection. If it stays closed, the Mapbox token is wrong or its limit for this month is used.</p>
            <Button variant="outline" className="h-10" onClick={onRetry}>Try again</Button>
          </AlertDescription>
        </Alert>
      </div>
    );
  }

  return (
    <>
      <div ref={box} role="region" aria-label={drawn ? "Street map" : "Satellite map"} className="size-full" />
      {drawn && (
        <p role="status" className="absolute top-3 left-3 max-w-[60%] rounded-full bg-secondary px-4 py-2 text-sm text-secondary-foreground shadow-raised">
          Street map. Satellite photos are not available now.
        </p>
      )}
      {state === "loading" && <Skeleton className="absolute inset-0 rounded-none" />}
      <div className="absolute top-3 right-3 flex flex-col gap-2">
        <Tool label="Zoom in" onClick={() => map.current?.zoomIn({ duration: 0 })}><Plus /></Tool>
        <Tool label="Zoom out" onClick={() => map.current?.zoomOut({ duration: 0 })}><Minus /></Tool>
        <Tool label="Turn the view" onClick={() => map.current?.jumpTo({ bearing: map.current.getBearing() + 45 })}><RotateCw /></Tool>
        {point && <Tool label="Show the building" onClick={show}><LocateFixed /></Tool>}
      </div>
      {createPortal(
        <button
          type="button"
          disabled={disabled}
          onKeyDown={onKey}
          onBlur={saveKeys}
          // A click on the pin is not a click on the map below it.
          onClick={(event) => event.stopPropagation()}
          aria-label="Place of the building. Drag it, or move it one metre with the arrow keys."
          className={cn(
            "flex size-control touch-none items-end justify-center rounded-full text-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
            !disabled && "cursor-grab active:cursor-grabbing"
          )}
        >
          <MapPin className="size-8 fill-background" />
        </button>,
        pin
      )}
    </>
  );
}

function Tool({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <Button type="button" variant="secondary" size="icon" className="size-control rounded-full shadow-raised" aria-label={label} onClick={onClick}>
      {children}
    </Button>
  );
}
