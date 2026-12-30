import { BufferTarget, CanvasSource, canEncodeVideo, Mp4OutputFormat, Output } from "mediabunny";
import { buildLevels, type Home } from "../F4-F8/home";
import { assetsReady } from "../F4-F8/kit";
import { palette } from "../F4-F8/materials";
import { pausePhotos } from "../F4-F8/photo";
import type { SceneInput } from "../F4-F8/scene";
import type { HomeState } from "../F4-F8/state";
import { nowAt, sunDay } from "../F4-F8/sun";
import { hiddenView } from "../F11/camera";
import { drawLabels, type Labels } from "../F11/files";
import type { Tokens } from "../plan-to-home/parts/three/use-tokens";
import { orbit, walk, type Angle, type Shot } from "./director";
import { sizeOf, type Detail, type Shape } from "./format";

export type Style = "day" | "evening";
export type ClipChoice = {
  /** Null: the full unit. */
  roomId: string | null; angle: Angle; style: Style; shape: Shape; detail: Detail;
};

const FPS = 24;
/** Bits for one point of one picture. */
const BITS = 0.2;
/** The 3D view draws a little more points than the clip has, so thin lines stay clean. */
const DRAWN = 1.125;
/** After this time, the clip does without a file that is still on its way. */
const FILES_MS = 8000;

/** This browser has no way to make an MP4. */
export class NoClipError extends Error {
  // The name of the class itself changes in the production build.
  name = "NoClipError";
}

/** Gives the page a moment. A timer waits a full second when the person looks at a different tab. */
const pause = () =>
  new Promise<void>((done) => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => {
      port1.close();
      done();
    };
    port2.postMessage(null);
  });

/** The sun for a style: high in the day, and just above the horizon in the evening, when the lamps show. */
function sunFor(home: HomeState, style: Style) {
  const day = sunDay(home.place, nowAt(home.place.timezone).date);
  const noon = day.reduce((a, b) => (b.altitude > a.altitude ? b : a));
  // Near the poles the sun can stay up or down for the full day. Then the nearest height is good enough.
  const [want, times] = style === "day" ? [40, day.filter((s) => s.minutes <= noon.minutes)] : [1.5, day.filter((s) => s.minutes >= noon.minutes)];
  return times.reduce((a, b) => (Math.abs(b.altitude - want) < Math.abs(a.altitude - want) ? b : a), noon);
}

/**
 * Makes a clip as an MP4 file, picture by picture. So a slow phone also gives a smooth clip. It has its
 * own 3D view that nobody sees. `photo` in the answer is false when this device cannot make photos, and the
 * clip shows the simple view. An abort of `signal` stops it with an AbortError.
 */
export async function makeClip({ home, state, levelIndex, choice, labels, colours, fileName, signal, onProgress }: {
  home: Home; state: HomeState; levelIndex: number; choice: ClipChoice; labels: Labels; colours: Tokens; fileName: string;
  signal: AbortSignal; onProgress: (part: number) => void;
}): Promise<{ file: File; seconds: number; photo: boolean }> {
  const { width, height } = sizeOf(choice.shape, choice.detail), bitrate = width * height * FPS * BITS;
  if (!(await canEncodeVideo("avc", { width, height, bitrate }).catch(() => false))) throw new NoClipError();

  const levels = buildLevels(home, state.floors), level = levels[levelIndex];
  const room = level.rooms.find(({ id }) => id === choice.roomId) ?? null;
  const doors = new Set(level.openings.filter(({ kind }) => kind === "door").map(({ id }) => id));
  // Made one time: the 3D view makes its materials again when an object here is a new one.
  const input: SceneInput = {
    colours: palette(colours), home, levels, levelIndex, northDeg: state.northDeg,
    wallColours: state.wallColours, finishes: state.finishes, rooms: state.rooms, walls: state.walls,
    inside: choice.angle === "walk" ? (room ?? level.rooms[0]).id : null,
    lamps: true, items: state.items, selectedItem: null, badItems: new Set(),
    // The person walks through the doors, so they are open.
    closed: new Set(state.closed.filter((id) => !doors.has(id))),
    sun: sunFor(state, choice.style), sunPath: [], sky: "sunny", windFromDeg: null,
  };

  const { view, close } = hiddenView(width * DRAWN, height * DRAWN);
  const goOn = pausePhotos();
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: "in-memory" }), target: new BufferTarget() });
  try {
    view.update(input);
    const floorY = view.floorY(levelIndex);
    const move = choice.angle === "orbit" ? orbit(level, room, floorY, width / height) : walk(home, level, room, state.items, view.ways(), floorY);

    let inside = input.inside;
    const enter = (shot: Shot) => {
      if (shot.room !== inside) view.update({ ...input, inside: (inside = shot.room) });
      return shot;
    };
    const shoot = (shot: Shot) => view.shoot(enter(shot).from, shot.to);
    // The first drawing asks for the files of the furniture.
    shoot(move.at(0));
    for (const end = performance.now() + FILES_MS; !assetsReady() && performance.now() < end;) {
      await new Promise((done) => setTimeout(done, 100));
      signal.throwIfAborted();
      shoot(move.at(0));
    }
    if (move.way) view.openWay(move.way);
    const film = (shot: Shot) => view.film(enter(shot).from, shot.to, width, height);
    const photo = choice.detail !== "quick" && await film(move.at(0)).then(() => true, (cause) => {
      console.warn("No photos for this clip", cause);
      return false;
    });

    const canvas = document.createElement("canvas"), sticker = document.createElement("canvas");
    canvas.width = sticker.width = width;
    canvas.height = sticker.height = height;
    const context = canvas.getContext("2d", { alpha: false }), stick = sticker.getContext("2d");
    if (!context || !stick) throw new NoClipError();
    context.imageSmoothingQuality = "high";
    drawLabels(stick, width, height, labels, colours);

    const source = new CanvasSource(canvas, { codec: "avc", bitrate, keyFrameInterval: 2 });
    output.addVideoTrack(source, { frameRate: FPS });
    await output.start();
    const frames = Math.round(move.seconds * FPS);
    for (let i = 0; i < frames; i++) {
      signal.throwIfAborted();
      const shot = move.at(i / (frames - 1)), picture = photo ? await film(shot) : shoot(shot);
      // The view from above has no background of its own.
      context.fillStyle = colours["--surface-1"];
      context.fillRect(0, 0, width, height);
      context.drawImage(picture, 0, 0, width, height);
      context.drawImage(sticker, 0, 0);
      await source.add(i / FPS, 1 / FPS);
      onProgress((i + 1) / frames);
      // The page shows the progress and hears "Stop".
      if (i % 4 === 0) await pause();
    }
    await output.finalize();
    return { file: new File([output.target.buffer!], fileName, { type: "video/mp4" }), seconds: move.seconds, photo };
  } finally {
    if (output.state !== "finalized") await output.cancel().catch(() => {});
    close();
    goOn();
  }
}
