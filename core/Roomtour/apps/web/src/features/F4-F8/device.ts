// What this device can do, so that a slow one gets less work and not a worse picture.

export type Device = {
  /** In GB. Only some browsers tell it. */
  deviceMemory?: number;
  hardwareConcurrency?: number;
  connection?: { saveData?: boolean };
};

/** Two frames of a normal screen, and a little more: below 33 frames in a second a drag is not smooth. */
const SLOW_MS = 30;
/** With frames this slow in the simple view, a photo is too much to start without a question. */
const WEAK_MS = 45;
const FRAMES = 8;
const LESS = 0.6;

/** Too weak for a photo at each stop. A value that the browser does not tell counts for nothing. */
export const isLowEnd = ({ deviceMemory, hardwareConcurrency, connection }: Device, frameMs = 0) =>
  (!!deviceMemory && deviceMemory <= 4) || (!!hardwareConcurrency && hardwareConcurrency <= 4) || !!connection?.saveData || frameMs > WEAK_MS;

/** Decides how many points the view draws while it moves. A still view always has all of them. */
export class Pace {
  /** The part of the full pixel ratio for a view that moves. */
  scale = 1;
  /** The time of a usual frame with all the points. 0 before the first measurement. */
  fullMs = 0;
  private gaps: number[] = [];
  private decided = false;

  /** The time between two frames of a move, in milliseconds. */
  add(gap: number) {
    this.gaps.push(gap);
    if (this.gaps.length < FRAMES) return;
    // The middle value, so one slow frame changes nothing.
    const usual = this.gaps.sort((a, b) => a - b)[FRAMES / 2];
    this.gaps = [];
    if (this.scale === 1) {
      this.fullMs = usual;
      if (usual > SLOW_MS && !this.decided) this.scale = LESS;
    } else if (!this.decided) {
      this.decided = true;
      // Fewer points did not help, so the graphics card is not the slow part.
      if (usual > this.fullMs * 0.85) this.scale = 1;
    }
  }
}
