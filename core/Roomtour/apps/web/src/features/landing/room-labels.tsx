import { LEVELS, type PlanRoom } from "./house-plan";

export type Unit = "m" | "ft";

/** The labels on the page. scene/label-pins.ts keeps every one on its room, outside React. */
export const pins = { root: null as HTMLElement | null, rooms: new Map<string, HTMLElement>() };

/** Every room with a name on the plan. The stairs need no label. */
export const NAMED = LEVELS[0].rooms.filter((r) => r.id !== "stairs");

const FEET = 3.28084;
const sizeOf = (r: PlanRoom, unit: Unit) => {
  const n = (metres: number) => (unit === "m" ? metres : metres * FEET).toFixed(1);
  return `${n(r.w)} × ${n(r.d)} ${unit}`;
};

/** The names and the sizes over the open rooms. They are page text and not a part of the 3D picture, so they stay sharp. */
export function RoomLabels({ unit }: { unit: Unit }) {
  return (
    <div
      ref={(node) => {
        pins.root = node;
      }}
      className="pointer-events-none invisible absolute inset-0 overflow-hidden"
    >
      {NAMED.map((room) => (
        <div
          key={room.id}
          ref={(node) => {
            if (node) pins.rooms.set(room.id, node);
            else pins.rooms.delete(room.id);
          }}
          className="absolute top-0 left-0"
        >
          <p className="brand-card -translate-x-1/2 -translate-y-1/2 rounded-lg px-2 py-1 text-center text-xs whitespace-nowrap shadow-raised sm:px-3 sm:py-1.5">
            <span className="block font-medium">{room.name}</span>
            <span className="block text-muted-foreground tabular-nums">{sizeOf(room, unit)}</span>
          </p>
        </div>
      ))}
    </div>
  );
}
