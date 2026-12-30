import type { Builder, Surface } from "./geometry";

/** Each piece has its back at -z and looks to +z. `Builder.at` turns it and puts it in the room. */
function sofa(b: Builder, w: number, cloth: Surface) {
  const h = w / 2;
  b.box("walnut", -h + 0.08, h - 0.08, 0.06, 0.14, -0.4, 0.4);
  b.soft(cloth, -h, h, 0.13, 0.36, -0.47, 0.47);
  b.soft(cloth, -h, h, 0.3, 0.82, -0.47, -0.24, 0.08);
  b.soft(cloth, -h, -h + 0.2, 0.3, 0.6, -0.47, 0.47, 0.07);
  b.soft(cloth, h - 0.2, h, 0.3, 0.6, -0.47, 0.47, 0.07);
  const seats = w > 1.2 ? Math.round(w / 0.8) : 1;
  const seat = (w - 0.42) / seats;
  for (let i = 0; i < seats; i++) {
    const x = -h + 0.21 + i * seat;
    b.soft(cloth, x + 0.01, x + seat - 0.01, 0.34, 0.5, -0.24, 0.46, 0.06);
    b.soft(cloth, x + 0.02, x + seat - 0.02, 0.48, 0.86, -0.3, -0.12, 0.08);
  }
  if (w > 1.2) {
    b.soft("olive", -h + 0.24, -h + 0.66, 0.5, 0.86, -0.12, 0.02, 0.06);
    b.soft("fabric", h - 0.62, h - 0.24, 0.5, 0.84, -0.12, 0.02, 0.06);
  }
}

function bed(b: Builder, w: number, throwCloth: Surface) {
  const h = w / 2;
  const back = -1.05;
  b.soft("walnut", -h - 0.35, h + 0.35, 0.1, 1.15, back - 0.02, back + 0.07, 0.02);
  b.box("walnut", -h - 0.04, h + 0.04, 0.14, 0.32, back, back + 2.1);
  b.soft("linen", -h, h, 0.3, 0.54, back + 0.06, back + 2.06, 0.07);
  b.soft("linen", -h - 0.03, h + 0.03, 0.34, 0.6, back + 0.62, back + 2.09, 0.07);
  b.soft(throwCloth, -h - 0.05, h + 0.05, 0.33, 0.625, back + 1.45, back + 2.0, 0.05);
  for (const side of w > 1.2 ? [-1, 1] : [0]) {
    const x = side * w * 0.245;
    b.soft("linen", x - 0.33, x + 0.33, 0.54, 0.72, back + 0.14, back + 0.54, 0.08);
    b.soft(throwCloth, x - 0.24, x + 0.24, 0.6, 0.82, back + 0.44, back + 0.6, 0.06);
  }
  for (const side of [-1, 1]) {
    const x = side * (h + 0.34);
    b.soft("walnut", x - 0.23, x + 0.23, 0.12, 0.5, back + 0.05, back + 0.45, 0.02);
    b.round("ceramic", x, back + 0.25, 0.5, 0.68, 0.07, 0.05);
    b.round("lamp", x, back + 0.25, 0.7, 0.9, 0.12, 0.09);
  }
}

function wardrobe(b: Builder, w: number) {
  b.box("cabinet", -w / 2, w / 2, 0.06, 2.4, -0.3, 0.28);
  const doors = Math.round(w / 0.55);
  for (let i = 0; i < doors; i++) {
    const x = -w / 2 + (i * w) / doors;
    b.box("cabinet", x + 0.006, x + w / doors - 0.006, 0.08, 2.38, 0.28, 0.3);
    b.box("metal", x + w / doors - 0.06, x + w / doors - 0.045, 1, 1.35, 0.3, 0.32);
  }
}

function chair(b: Builder, cloth: Surface) {
  b.soft(cloth, -0.22, 0.22, 0.42, 0.49, -0.22, 0.22, 0.03);
  b.soft(cloth, -0.21, 0.21, 0.52, 0.84, -0.23, -0.18, 0.02);
  for (const x of [-0.19, 0.19]) {
    b.box("walnut", x - 0.015, x + 0.015, 0, 0.44, 0.16, 0.19);
    b.box("walnut", x - 0.015, x + 0.015, 0, 0.8, -0.22, -0.19);
  }
}

function table(b: Builder, w: number, d: number) {
  b.soft("walnut", -w / 2, w / 2, 0.7, 0.75, -d / 2, d / 2, 0.02);
  for (const x of [-w / 2 + 0.14, w / 2 - 0.14]) b.box("metal", x - 0.03, x + 0.03, 0, 0.7, -d / 2 + 0.1, d / 2 - 0.1);
}

function screen(b: Builder, w: number) {
  b.box("walnut", -w / 2, w / 2, 0.16, 0.5, -0.2, 0.2);
  b.box("metal", -w / 2 + 0.1, w / 2 - 0.1, 0, 0.16, -0.12, 0.12);
  b.box("metal", -w * 0.3, w * 0.3, 0.72, 0.72 + w * 0.34, -0.21, -0.16);
  b.round("ceramic", w * 0.4, 0, 0.5, 0.74, 0.05, 0.08);
}

/** A framed picture on the wall behind it. */
function picture(b: Builder, w: number, h: number) {
  b.box("walnut", -w / 2 - 0.03, w / 2 + 0.03, 1.2, 1.26 + h, 0, 0.025);
  b.box("linen", -w / 2, w / 2, 1.23, 1.23 + h, 0.02, 0.03);
  b.box("olive", -w * 0.3, w * 0.08, 1.23 + h * 0.2, 1.23 + h * 0.75, 0.03, 0.032);
  b.box("fabric", -w * 0.04, w * 0.32, 1.23 + h * 0.35, 1.23 + h * 0.85, 0.032, 0.034);
}

export function furnish(b: Builder, level: number) {
  if (level === 0) {
    // Living room.
    b.box("rug", -4.9, -1.1, 0.03, 0.045, 0.1, 3.4);
    b.at(-3, 2.95, 2, () => sofa(b, 2.5, "linen"));
    b.at(-5.2, 1.0, 1, () => sofa(b, 0.95, "olive"));
    b.at(-3.1, -0.7, 0, () => screen(b, 2.6));
    b.round("walnut", -3.0, 1.45, 0.34, 0.39, 0.52);
    b.round("walnut", -3.0, 1.45, 0.03, 0.34, 0.16, 0.24);
    b.round("ceramic", -2.85, 1.35, 0.39, 0.5, 0.06, 0.1);
    b.box("fabric", -3.3, -3.05, 0.39, 0.43, 1.5, 1.68);
    b.round("metal", -4.65, 3.3, 0.03, 0.06, 0.15);
    b.round("metal", -4.65, 3.3, 0.06, 1.5, 0.012);
    b.round("lamp", -4.65, 3.3, 1.42, 1.72, 0.2, 0.15);
    b.at(0.92, 4.1, 3, () => picture(b, 0.9, 1.1));

    // Dining room.
    b.at(0, -3, 0, () => table(b, 2, 0.95));
    for (const x of [-0.62, 0, 0.62]) {
      b.at(x, -3.72, 0, () => chair(b, "fabric"));
      b.at(x, -2.28, 2, () => chair(b, "fabric"));
    }
    b.round("ceramic", 0, -3, 0.75, 0.86, 0.1, 0.18);

    // Kitchen: two runs of cabinets, a fridge and an island.
    b.box("cabinet", -5.88, -2.2, 0.1, 0.88, -4.88, -4.32);
    b.box("cabinet", -5.88, -5.32, 0.1, 0.88, -4.32, -1.8);
    b.box("metal", -5.8, -2.2, 0.03, 0.1, -4.8, -4.4);
    b.box("ceramic", -5.9, -2.18, 0.88, 0.92, -4.9, -4.28);
    b.box("ceramic", -5.9, -5.28, 0.88, 0.92, -4.28, -1.8);
    b.box("ceramic", -5.88, -2.2, 0.92, 1.5, -4.9, -4.885);
    for (let x = -5.2; x < -2.3; x += 0.6) b.box("metal", x, x + 0.008, 0.12, 0.87, -4.325, -4.316);
    b.box("walnut", -5.88, -4.45, 1.5, 2.25, -4.88, -4.55);
    b.box("walnut", -3.35, -2.2, 1.5, 2.25, -4.88, -4.55);
    b.box("lamp", -5.8, -4.5, 1.485, 1.5, -4.62, -4.6);
    b.box("lamp", -3.3, -2.25, 1.485, 1.5, -4.62, -4.6);
    b.box("metal", -4.3, -3.5, 1.65, 1.72, -4.88, -4.42);
    b.box("metal", -4.05, -3.75, 1.72, 2.97, -4.88, -4.65);
    b.box("metal", -4.25, -3.55, 0.92, 0.928, -4.78, -4.42);
    b.box("metal", -5.75, -5.42, 0.915, 0.925, -3.35, -2.75);
    b.round("metal", -5.78, -3.05, 0.92, 1.2, 0.015);
    b.box("metal", -5.78, -5.58, 1.19, 1.215, -3.06, -3.04);
    b.box("ceramic", -5.88, -5.22, 0.05, 1.95, -1.78, -1.1);
    b.box("metal", -5.22, -5.19, 0.9, 1.5, -1.74, -1.71);
    b.box("cabinet", -4.55, -3.35, 0.03, 0.88, -3.05, -2.4);
    b.box("ceramic", -4.65, -3.25, 0.88, 0.93, -3.12, -2.12);
    b.round("walnut", -3.95, -2.75, 0.93, 1.0, 0.12, 0.17);
    for (const x of [-4.3, -3.6]) {
      b.round("walnut", x, -1.95, 0.62, 0.67, 0.17);
      b.round("metal", x, -1.95, 0.03, 0.62, 0.02);
      b.round("metal", x, -1.95, 0.03, 0.045, 0.17);
    }

    // Bedroom.
    b.box("rug", 3.1, 5.7, 0.03, 0.045, 0.4, 2.6);
    b.at(4.5, 0.2, 0, () => bed(b, 1.6, "olive"));
    b.at(2.88, 2.4, 1, () => wardrobe(b, 1.65));
    b.at(5.4, 4.0, 3, () => sofa(b, 0.9, "fabric"));
    return;
  }

  // Main bedroom.
  b.box("rug", -4.9, -1.5, 0.03, 0.045, 0.8, 3.2);
  b.at(-3.2, 1.15, 0, () => bed(b, 1.8, "olive"));
  b.at(-0.88, 2.6, 3, () => wardrobe(b, 1.65));
  b.at(-5.2, 4.1, 1, () => sofa(b, 0.95, "fabric"));
  // Bedroom 2.
  b.box("rug", -5.4, -2.9, 0.03, 0.045, -2.9, -0.8);
  b.at(-4.2, -1.15, 2, () => bed(b, 1.5, "fabric"));
  b.at(-3.9, -4.55, 0, () => table(b, 1.4, 0.6));
  b.at(-3.9, -4.0, 2, () => chair(b, "olive"));
  // Lounge.
  b.box("rug", -0.9, 1.3, 0.03, 0.045, -3.7, -1.6);
  b.at(-0.95, -2.7, 1, () => sofa(b, 1.9, "linen"));
  b.at(1.7, -3.6, 3, () => screen(b, 1.7));
  b.round("walnut", 0.25, -2.7, 0.03, 0.4, 0.3);
  // Bedroom 3.
  b.box("rug", 3, 5.6, 0.03, 0.045, 0.4, 2.6);
  b.at(4.4, 0.2, 0, () => bed(b, 1.5, "fabric"));
  b.at(2.4, 2.7, 1, () => wardrobe(b, 1.65));
}

/** Pots for plants: x, z, floor. garden.tsx puts the leaves on them. */
export const PLANTS: [number, number, number][] = [
  [0.6, -0.55, 0], [-5.55, 4.4, 0], [1.6, -4.55, 0], [5.55, 3.0, 0], [-5.55, 0.5, 1], [1.6, -4.6, 1], [5.5, 4.4, 1],
];
