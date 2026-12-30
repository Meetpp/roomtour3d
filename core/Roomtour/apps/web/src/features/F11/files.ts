import type { Tokens } from "@/features/plan-to-home/parts/three/use-tokens";
import { cutToFit, pictureSize } from "./pictures";

export type Labels = {
  /** The project and the room. */
  name: string;
  /** The referral code. */
  code: string | null;
  estimate: string;
  /** Only for sample data. */
  sample: string | null;
};

/** The labels of a picture or a clip. Nobody can take "Estimate" away. */
export function drawLabels(context: CanvasRenderingContext2D, width: number, height: number, labels: Labels, colours: Tokens) {
  const unit = Math.min(width, height) / 720;
  const margin = 24 * unit;
  const chipHeight = 46 * unit;
  const inner = 18 * unit;
  context.font = `500 ${24 * unit}px ${getComputedStyle(document.body).fontFamily}`;
  context.textBaseline = "middle";
  const measure = (text: string) => context.measureText(text).width;

  const chip = (text: string, side: "left" | "right", y: number, space = width - 2 * margin, end = "") => {
    const shown = cutToFit(text, space - 2 * inner, measure, end);
    const chipWidth = measure(shown) + 2 * inner;
    const x = side === "left" ? margin : width - margin - chipWidth;
    context.fillStyle = colours["--surface-2"];
    context.beginPath();
    context.roundRect(x, y, chipWidth, chipHeight, chipHeight / 2);
    context.fill();
    context.fillStyle = colours["--foreground"];
    context.fillText(shown, x + inner, y + chipHeight / 2);
    return chipWidth;
  };

  const bottom = height - margin - chipHeight;
  // "Estimate" and the code must always show, so a long name gets the space that is left.
  const taken = chip(labels.estimate, "right", bottom);
  chip(labels.name, "left", bottom, width - 3 * margin - taken, labels.code ? ` · ${labels.code}` : "");
  chip("Room Tour 3D", "left", margin);
  if (labels.sample) chip(labels.sample, "right", margin);
}

/** Draws the labels into the picture, so they stay when somebody sends it on. */
export async function labelled(
  picture: HTMLCanvasElement,
  labels: Labels,
  colours: Tokens,
  fileName: string
): Promise<File> {
  const { width, height } = pictureSize(picture.width, picture.height);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("This browser cannot make a picture.");

  // The view from above has no background of its own.
  context.fillStyle = colours["--surface-1"];
  context.fillRect(0, 0, width, height);
  context.imageSmoothingQuality = "high";
  context.drawImage(picture, 0, 0, width, height);

  drawLabels(context, width, height, labels, colours);

  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg", 0.92));
  // A phone has little memory for canvases, so give it back now.
  canvas.width = picture.width = 0;
  if (!blob) throw new Error("This browser cannot make a picture.");
  return new File([blob], fileName, { type: "image/jpeg" });
}

export function download(file: File) {
  const url = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.href = url;
  link.download = file.name;
  // Not in the page: "I am interested" (F20) stops a click on a link in the page and asks its question.
  link.click();
  // The browser still reads the file after the click.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

const loadZip = () => import("three/examples/jsm/libs/fflate.module.js");
const loadCamera = () => import("./camera");

/** The part that takes the pictures. Null: the server does not have this file any more, or there is no connection. */
export const cameraPart = () => loadCamera().catch(() => null);

/**
 * Loads what the pictures need while the buyer looks at the home. A new version of the app removes the
 * files of the old one, so a page that stays open could not make pictures after that.
 */
export function preparePictures() {
  // A failure here has no effect. The button tries again and shows a message.
  loadCamera().catch(() => {});
  loadZip().catch(() => {});
}

/** One ZIP file, because a browser can block many downloads at the same time. */
export async function zipped(files: File[], name: string): Promise<File> {
  const { zipSync } = await loadZip();
  const entries = await Promise.all(
    files.map(async (file) => [file.name, new Uint8Array(await file.arrayBuffer())] as const)
  );
  // Level 0: a JPG is compressed already.
  const zip = zipSync(Object.fromEntries(entries), { level: 0 });
  return new File([new Uint8Array(zip)], name, { type: "application/zip" });
}

/** Chrome sends 10 files at most. */
const MOST_TO_SEND = 10;

/** True when this device has a share window that takes pictures, for example for WhatsApp. */
export const canSend = (files: File[]) =>
  files.length > 0 && files.length <= MOST_TO_SEND && Boolean(navigator.canShare?.({ files }));
