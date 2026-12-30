import { useFrame } from "@react-three/fiber";
import { Vector3 } from "three";
import { NAMED, pins } from "../room-labels";
import { labelsAt, stage } from "../stage";

/** A free place on the floor of each room, so its label hides no furniture: x and z in metres. */
const SPOTS: Record<string, [number, number]> = {
  kitchen: [-3.8, -3.7],
  dining: [0, -5.1],
  toilet: [3.15, -5],
  store: [5, -3.5],
  living: [-0.3, 2],
  entrance: [1.75, 0.4],
  bed: [4.3, 3],
};
/** On a phone the rooms are narrow, so the labels need other places. */
const PHONE: Record<string, [number, number]> = {
  dining: [-0.3, -5],
  toilet: [3.3, -5.3],
  store: [4.9, -3.2],
  entrance: [1.75, 0.4],
  living: [-1.6, 1.2],
  bed: [4.3, 3.4],
};

const point = new Vector3();

/** Keeps the labels of room-labels.tsx on their rooms while the camera moves. */
export function LabelPins({ still }: { still: boolean }) {
  useFrame(({ camera, size }) => {
    if (!pins.root) return;
    const shown = labelsAt(stage.progress, still);
    pins.root.style.visibility = shown > 0 ? "visible" : "hidden";
    pins.root.style.opacity = String(shown);
    if (shown === 0) return;
    // The camera moved in this frame, and the drawing comes later.
    camera.updateMatrixWorld();
    for (const { id } of NAMED) {
      const [x, z] = (size.width < 640 && PHONE[id]) || SPOTS[id];
      point.set(x, 0.1, z).project(camera);
      const label = pins.rooms.get(id);
      if (label) label.style.transform = `translate(${((point.x + 1) / 2) * size.width}px, ${((1 - point.y) / 2) * size.height}px)`;
    }
  });
  return null;
}
