import { Vector3 } from "three";
import { buildLevels, homeCentre, SIDES, type Home } from "@/features/F4-F8/home";
import { assetsReady } from "@/features/F4-F8/kit";
import { palette } from "@/features/F4-F8/materials";
import { HomeView } from "@/features/F4-F8/scene";
import type { HomeState } from "@/features/F4-F8/state";
import { nowAt, sunAt } from "@/features/F4-F8/sun";
import type { Tokens } from "@/features/plan-to-home/parts/three/use-tokens";
import { copyOf } from "./pictures";
import { positionsIn, type Point } from "./positions";

/** The points of one picture. With this shape, the 3D view looks into a room with a wide angle. */
const WIDTH = 1600;
const HEIGHT = 1231;
/** After this time, the pictures do without a file that is still on its way. */
const FILES_MS = 8000;

const nothing = () => {};

/** A 3D view that nobody sees, with this many points. Call `close` at the end. Clips (F10) use it too. */
export function hiddenView(width: number, height: number, onDrawn: () => void = nothing) {
  const box = document.createElement("div");
  const canvas = document.createElement("canvas");
  // The 3D view draws 2 points for each pixel of a sharp screen.
  const sharp = Math.min(window.devicePixelRatio, 2);
  box.style.cssText = `position:fixed;top:0;visibility:hidden;width:${width / sharp}px;height:${height / sharp}px`;
  box.append(canvas);
  document.body.append(box);

  const remove = () => {
    // A browser keeps only some 3D canvases alive. Without this, the view of the visitor could stop.
    canvas.getContext("webgl2")?.getExtension("WEBGL_lose_context")?.loseContext();
    box.remove();
  };
  try {
    // A slow photo of each position is too much here, so there is no canvas for it.
    const view = new HomeView(canvas, null, {
      onSelectItem: nothing, onMoveItem: nothing, onPickWall: nothing, onEnter: nothing, onTapRoom: nothing, onPhoto: nothing,
      onLabels: onDrawn,
    });
    return {
      view, canvas,
      close() {
        view.dispose();
        remove();
      },
    };
  } catch (cause) {
    remove();
    throw cause;
  }
}

/**
 * Takes the pictures of the rooms, with the furniture and the colours of `state`. It has its own 3D
 * view that nobody sees, so the view of the visitor stays as it is. Call `close` at the end.
 */
export function openCamera(home: Home, state: HomeState, tokens: Tokens) {
  const levels = buildLevels(home, state.floors);
  const doors = levels[0].openings.filter(({ kind }) => kind === "door").map(({ id }) => id);
  const { date } = nowAt(state.place.timezone);
  // Made one time: the 3D view makes its materials again when an object here is a new one.
  const input = {
    colours: palette(tokens), home, levels, levelIndex: 0, northDeg: state.northDeg,
    wallColours: state.wallColours, finishes: state.finishes, rooms: state.rooms, walls: state.walls,
    lamps: true, items: state.items, selectedItem: null, badItems: new Set<string>(),
    // An open door can fill half of the picture.
    closed: new Set([...state.closed, ...doors]),
    sun: sunAt(state.place, date, 10 * 60), sunPath: [], sky: "sunny" as const, windFromDeg: null,
  };

  let drawn = nothing;
  // The 3D view calls this at the end of each drawing.
  const { view, canvas, close } = hiddenView(WIDTH, HEIGHT, () => drawn());

  /** Moves the camera. `then` runs in the same step as the next drawing, because later the canvas is empty. */
  const draw = <T>(move: () => void, then: () => T) =>
    new Promise<T>((resolve) => {
      drawn = () => {
        drawn = nothing;
        resolve(then());
      };
      move();
    });

  // The 3D view can stand at each point, but this part of it is not public. If it changes, we look at the 4 walls.
  const { look } = view as unknown as { look?: (from: Vector3, to: Vector3) => void };
  const centre = homeCentre(levels[0]);
  const point = ([x, y]: Point) => new Vector3(x - centre.x, 0, y - centre.y);

  return {
    /** The room from 4 positions: from each corner to the opposite one. */
    async take(roomId: string): Promise<HTMLCanvasElement[]> {
      const room = levels[0].rooms.find(({ id }) => id === roomId)!;
      view.update({ ...input, inside: roomId });

      // The first drawing asks for the files of the furniture. Most of them are here, from the view of the visitor.
      const end = performance.now() + FILES_MS;
      const again = () => draw(() => view.face(roomId, SIDES[0]), nothing);
      await again();
      while (!assetsReady() && performance.now() < end) {
        await new Promise((done) => setTimeout(done, 100));
        await again();
      }

      const moves = look
        ? positionsIn(room, state.items).map(({ from, to }) => () => look.call(view, point(from), point(to)))
        : SIDES.map((side) => () => view.face(roomId, side));
      const pictures: HTMLCanvasElement[] = [];
      for (const move of moves) pictures.push(await draw(move, () => copyOf(canvas)));
      return pictures;
    },
    close,
  };
}
