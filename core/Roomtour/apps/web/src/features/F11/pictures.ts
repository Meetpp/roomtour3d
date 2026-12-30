/** What a canvas shows now. A 3D canvas gives this only in the same step in which it draws. */
export function copyOf(canvas: HTMLCanvasElement): HTMLCanvasElement {
  const copy = document.createElement("canvas");
  copy.width = canvas.width;
  copy.height = canvas.height;
  copy.getContext("2d")?.drawImage(canvas, 0, 0);
  return copy;
}

/**
 * What the visitor sees now. `place` is our box around the 3D view. The view draws again when its size
 * changes, so our box gets 1 pixel smaller for a moment, and we copy the canvas right after that drawing.
 */
export function pictureOfView(place: HTMLElement): Promise<HTMLCanvasElement> {
  const canvas = place.querySelector("canvas");
  const box = canvas?.parentElement;
  if (!canvas || !box || canvas.getContext("webgl2")?.isContextLost()) {
    return Promise.reject(new Error("There is no 3D view."));
  }
  return new Promise((resolve) => {
    const watch = new ResizeObserver(() =>
      // The view saw the new size before us, so it also draws before us.
      requestAnimationFrame(() => {
        watch.disconnect();
        resolve(copyOf(canvas));
        place.style.paddingRight = "";
      }),
    );
    place.style.paddingRight = "1px";
    watch.observe(box);
  });
}

/** Letters, their marks and digits of each language. The rest is not safe in a file name. */
const clean = (text: string, max: number) =>
  text
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, "-")
    .slice(0, max)
    .replace(/^-+|-+$/g, "");

/** One file name for each picture. The number keeps two rooms with the same name apart. */
export function pictureNames(project: string, rooms: string[]): string[] {
  return rooms.map((room, index) => {
    const number = String(index + 1).padStart(2, "0");
    return `${["RoomTour3D", clean(project, 40), number, clean(room, 30)].filter(Boolean).join("-")}.jpg`;
  });
}

const LONG_SIDE = 1600;

/** The size of a saved picture: the shape stays, and it is the same on each screen. */
export function pictureSize(width: number, height: number) {
  const scale = LONG_SIDE / Math.max(width, height);
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

/** Cuts a text that is too long, and shows that it is cut. The end, for example the referral code, always shows in full. */
export function cutToFit(text: string, space: number, measure: (text: string) => number, end = ""): string {
  if (measure(text + end) <= space) return text + end;
  const letters = [...text];
  while (letters.length && measure(`${letters.join("")}…${end}`) > space) letters.pop();
  return `${letters.join("")}…${end}`;
}
