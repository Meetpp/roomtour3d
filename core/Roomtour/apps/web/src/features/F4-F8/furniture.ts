import * as THREE from "three";
import { SEAT, styleOf, type Item } from "./fit.ts";
import { add, board, cushion, pampas, pillow as square, strips, type Kit } from "./kit.ts";
import { mix, shade } from "./materials.ts";
import { isModel, MODELS } from "./models.ts";

/** The furniture. `onWall` is false when a TV has a window or nothing behind it. The back of the item is at -z, and the sizes are the sizes of the fit check. */
export function buildItem(kit: Kit, item: Pick<Item, "type" | "w" | "d" | "h" | "style" | "fabric">, onWall = true): THREE.Group {
  const g = new THREE.Group();
  const { w, d, h } = item;
  const style = styleOf(item);
  const hex = item.fabric ?? kit.c.fabric;
  const soft = kit.fabric(hex), accent = kit.fabric(shade(hex, 0.72)), white = kit.fabric(kit.c.daylight);

  const legs = (lw: number, ld: number, lh: number, material: THREE.Material, r = 0.018, inset = 0.05) => {
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      add(g, new THREE.CylinderGeometry(r, r * 0.65, lh, 12), material, sx * (lw / 2 - inset), lh / 2, sz * (ld / 2 - inset));
    }
  };
  const vase = (x: number, y: number, z: number, high = 0.26) => {
    const model = kit.model("vase", high * 0.52, high, high * 0.52);
    if (model) { model.position.set(x, y, z); g.add(model); }
    const grass = add(g, pampas(), kit.make("pampas", () => new THREE.MeshStandardMaterial({ color: mix(kit.c.linen, kit.c.wood, 0.18), roughness: 1, side: THREE.DoubleSide })), x, y + high * 0.72, z);
    grass.scale.setScalar(high * 3.1);
  };
  const fluted = (x: number, y: number, z: number, fw: number, fh: number, material: THREE.Material) => {
    const n = Math.max(2, Math.round(fw / 0.035)), step = fw / n;
    strips(g, Array.from({ length: n }, (_, i) => [x - fw / 2 + step * (i + 0.5), y, z, step * 0.66, fh, 0.016]), material);
  };
  const pillow = (x: number, y: number, z: number, turn: [number, number, number], material: THREE.Material, s = 0.42) =>
    add(g, square(s * 1.06, 0.17), material, x, y, z, turn);

  const place = (name: Parameters<Kit["model"]>[0], mw: number, mh: number, md: number, x = 0, y = 0, z = 0, turn = 0) => {
    const model = name === "tableLamp" || item.type.endsWith("Lamp") ? kit.lampModel(name, mw, mh, md) : kit.model(name, mw, mh, md);
    if (!model) return;
    model.position.set(x, y, z);
    model.rotation.y = turn;
    g.add(model);
  };

  // A TV unit gets its TV below. The other models are complete.
  if (isModel(item.type, style) && item.type !== "tvUnit") {
    const model: { w: number; chair?: string; round?: boolean } = MODELS[style];
    if (!isModel("chair", model.chair)) place(style, w, h, d);
    else {
      const { chair, round } = model, c = MODELS[chair], tw = round ? w - 0.7 : w, td = d - 0.7;
      place(style, tw, h, td);
      vase(0, h, 0, 0.3);
      const seats = round ? 1 : Math.max(1, Math.floor(tw / 0.65)), out = d / 2 - c.d / 2;
      for (const s of [-1, 1]) for (let i = 0; i < seats; i++) place(chair, c.w, c.h, c.d, (i - (seats - 1) / 2) * (tw / seats) * 0.94, 0, s * out, s > 0 ? Math.PI : 0);
      if (round) for (const s of [-1, 1]) place(chair, c.w, c.h, c.d, s * (w / 2 - c.d / 2), 0, 0, (-s * Math.PI) / 2);
    }
    if (item.type === "sideTable") place("tableLamp", 0.24, 0.43, 0.24, 0, h, 0);
    if (item.type === "sideboard") vase(w * 0.3, h, 0, 0.3);
    if (item.type === "hangingLamp") {
      const beam = new THREE.Object3D();
      beam.userData.beam = 6;
      g.add(beam);
    }
  } else switch (item.type) {
    case "sofa": {
      if (style === "curved") {
        add(g, cushion(w, 0.34, d, 0.17, 0.01), soft, 0, 0.2, 0);
        add(g, cushion(w * 0.9, 0.2, d * 0.74, 0.09, 0.03), soft, 0, 0.42, d * 0.1);
        add(g, cushion(w, h - 0.2, 0.28, 0.14, 0.03), soft, 0, 0.2 + (h - 0.2) / 2, -d / 2 + 0.14);
        for (const s of [-1, 1]) add(g, cushion(0.26, 0.4, d * 0.86, 0.13, 0.03), soft, s * (w / 2 - 0.13), 0.4, -d * 0.02);
        pillow(-w * 0.28, 0.66, -d * 0.12, [-0.3, 0.25, 0.08], accent);
        pillow(w * 0.28, 0.66, -d * 0.12, [-0.3, -0.25, -0.05], white);
        break;
      }
      const corner = style === "corner", depth = corner ? Math.min(SEAT, d) : d, arm = 0.1, back = 0.2, foot = 0.12, top = 0.44;
      const zBack = -d / 2, frame = 0.1;
      const metal = kit.black();
      // The row of seats along the back.
      add(g, cushion(w, frame, depth, 0.04, 0), soft, 0, foot + frame / 2, zBack + depth / 2);
      const left = corner ? -w / 2 + back : -w / 2 + arm, right = w / 2 - arm;
      const n = Math.max(1, Math.round((right - left) / 0.78)), each = (right - left) / n;
      for (let i = 0; i < n; i++) {
        const x = left + each * (i + 0.5);
        add(g, cushion(each - 0.008, top - foot - frame, depth - back - 0.02, 0.05, 0.018), soft, x, (foot + frame + top) / 2, zBack + back + (depth - back) / 2);
        add(g, cushion(each - 0.02, h - top + 0.06, 0.18, 0.075, 0.03), soft, x, (h + top) / 2 - 0.02, zBack + back - 0.02, [-0.13, 0, 0]);
      }
      add(g, cushion(w, h - 0.18 - foot, 0.1, 0.045, 0), soft, 0, foot + (h - 0.18 - foot) / 2, zBack + 0.05);
      add(g, cushion(arm, 0.5, depth, 0.045, 0.006), soft, w / 2 - arm / 2, foot + 0.25, zBack + depth / 2);
      if (corner) {
        // The long part on the left, with its own back.
        const long = d - depth, z = zBack + depth + long / 2;
        add(g, cushion(depth, frame, long + 0.1, 0.04, 0), soft, -w / 2 + depth / 2, foot + frame / 2, z - 0.05);
        add(g, cushion(depth - back, top - foot - frame, long, 0.05, 0.018), soft, -w / 2 + back + (depth - back) / 2, (foot + frame + top) / 2, z);
        add(g, cushion(0.1, h - 0.18 - foot, d, 0.045, 0), soft, -w / 2 + 0.05, foot + (h - 0.18 - foot) / 2, 0);
        for (let i = 0; i < 2; i++) {
          const l = (d - back) / 2;
          add(g, cushion(0.18, h - top + 0.06, l - 0.02, 0.075, 0.03), soft, -w / 2 + back - 0.02, (h + top) / 2 - 0.02, zBack + back + l * (i + 0.5), [0, 0, 0.13]);
        }
        for (const [x, z2] of [[-w / 2 + 0.08, d / 2 - 0.08], [-w / 2 + depth - 0.08, d / 2 - 0.08]]) add(g, new THREE.CylinderGeometry(0.014, 0.014, foot, 10), metal, x, foot / 2, z2);
      } else add(g, cushion(arm, 0.5, depth, 0.045, 0.006), soft, -w / 2 + arm / 2, foot + 0.25, zBack + depth / 2);
      for (const x of [-w / 2 + 0.08, w / 2 - 0.08]) for (const z of [zBack + 0.08, zBack + depth - 0.08]) add(g, new THREE.CylinderGeometry(0.014, 0.014, foot, 10), metal, x, foot / 2, z);
      const y = top + 0.19, z = zBack + back + 0.15;
      pillow(right - 0.24, y, z, [-0.32, -0.3, 0.06], accent);
      pillow(right - 0.55, y - 0.01, z + 0.05, [-0.42, -0.12, -0.1], white, 0.38);
      pillow(left + 0.3, y, z, [-0.32, 0.35, 0.1], accent);
      break;
    }

    case "doubleBed":
    case "singleBed": {
      const top = 0.52, wide = item.type === "doubleBed";
      if (style === "wood") {
        add(g, board(w, 0.16, d - 0.05, "x"), kit.wood(), 0, 0.24, 0.025);
        legs(w, d, 0.17, kit.wood(), 0.03, 0.08);
        fluted(0, h * 0.62, -d / 2 + 0.05, w, h * 0.7, kit.wood());
        add(g, board(w, h - 0.2, 0.03, "y"), kit.wood(), 0, 0.2 + (h - 0.2) / 2, -d / 2 + 0.02);
      } else {
        add(g, cushion(w, 0.28, d - 0.08, 0.05, 0), soft, 0, 0.2, 0.04);
        const n = Math.round(w / 0.2), each = w / n, high = h + 0.15;
        for (let i = 0; i < n; i++) add(g, cushion(each - 0.004, high - 0.06, 0.09, 0.04, 0.012), soft, -w / 2 + each * (i + 0.5), 0.06 + (high - 0.06) / 2, -d / 2 + 0.045);
      }
      add(g, cushion(w - 0.06, 0.2, d - 0.16, 0.07, 0.01), white, 0, top - 0.12, 0.05);
      add(g, cushion(w + 0.02, 0.13, d * 0.66, 0.06, 0.02), white, 0, top - 0.02, d * 0.16);
      add(g, cushion(w + 0.04, 0.05, d * 0.24, 0.024, 0.006), soft, 0, top + 0.05, d * 0.3);
      for (const s of wide ? [-1, 1] : [0]) {
        const x = s * w * 0.25, pw = wide ? w / 2 - 0.1 : w - 0.2;
        add(g, cushion(pw, 0.13, 0.42, 0.06, 0.035), white, x, top + 0.12, -d / 2 + 0.34, [0.42, 0, 0]);
        add(g, cushion(pw * 0.8, 0.12, 0.36, 0.055, 0.035), accent, x, top + 0.14, -d / 2 + 0.5, [0.62, 0, 0]);
      }
      break;
    }

    case "diningTable": {
      const depth = d * 0.52, stone = style === "marble", wood = kit.wood(stone ? "walnut" : "oak");
      add(g, board(w, 0.035, depth, "x", 0.016), stone ? kit.marble() : wood, 0, h - 0.018, 0);
      add(g, board(w - 0.24, 0.05, depth - 0.24, "x"), wood, 0, h - 0.06, 0);
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
        add(g, new THREE.CylinderGeometry(0.036, 0.022, h - 0.04, 14), wood, sx * (w / 2 - 0.13), (h - 0.04) / 2, sz * (depth / 2 - 0.11), [sz * 0.04, 0, -sx * 0.04]);
      }
      vase(0, h, 0, 0.3);
      const seats = Math.max(1, Math.floor(w / 0.68));
      for (const sz of [-1, 1]) for (let i = 0; i < seats; i++) {
        const seat = chair(kit, soft, wood);
        seat.position.set((i - (seats - 1) / 2) * (w / seats) * 0.94, 0, sz * (d / 2 - 0.26));
        seat.rotation.y = sz > 0 ? Math.PI : 0;
        g.add(seat);
      }
      for (const sz of [-1, 1]) for (let i = 0; i < seats; i++) {
        const x = (i - (seats - 1) / 2) * (w / seats) * 0.94, z = sz * (depth / 2 - 0.2);
        add(g, new THREE.CylinderGeometry(0.14, 0.09, 0.012, 32), kit.black(), x, h + 0.007, z);
        add(g, new THREE.CylinderGeometry(0.11, 0.07, 0.014, 32), kit.gloss(kit.c.daylight), x, h + 0.02, z);
        // A napkin in a ring.
        for (const s of [-1, 1]) add(g, square(0.12, 0.03), accent, x + s * 0.05, h + 0.045, z, [-Math.PI / 2, s * 0.22, Math.PI / 4]);
        add(g, new THREE.TorusGeometry(0.017, 0.005, 10, 24), kit.brass(), x, h + 0.046, z, [0, Math.PI / 2, 0]);
        // A wine glass: foot, stem and bowl in one line that turns around.
        const line = [[0.034, 0], [0.032, 0.003], [0.005, 0.008], [0.004, 0.09], [0.018, 0.1], [0.036, 0.128], [0.038, 0.155], [0.029, 0.21]].map(([a, b]) => new THREE.Vector2(a, b));
        add(g, new THREE.LatheGeometry(line, 32), kit.crystal(), x + 0.17, h, z - sz * 0.13).castShadow = false;
      }
      break;
    }

    case "coffeeTable":
      if (style === "round") {
        const top = add(g, new THREE.CylinderGeometry(0.5, 0.485, 0.028, 56), kit.marble(), 0, h - 0.014, 0);
        top.scale.set(w, 1, d);
        const base = add(g, new THREE.CylinderGeometry(0.16, 0.2, h - 0.028, 40), kit.wood("walnut"), 0, (h - 0.028) / 2, 0);
        base.scale.set(w, 1, d);
      } else {
        add(g, board(w, 0.035, d, "x", 0.015), kit.wood(), 0, h - 0.018, 0);
        add(g, board(w - 0.14, 0.02, d - 0.12, "x"), kit.wood(), 0, h * 0.42, 0);
        legs(w, d, h - 0.03, kit.wood(), 0.024, 0.06);
      }
      add(g, board(0.27, 0.025, 0.2, "x"), kit.paint(kit.c.outside), -0.04, h + 0.013, 0.03, [0, 0.3, 0]);
      add(g, board(0.24, 0.022, 0.17, "x"), kit.paint(kit.c.daylight), -0.04, h + 0.036, 0.03, [0, 0.12, 0]);
      vase(-0.04, h + 0.047, 0.03, 0.24);
      break;

    case "desk":
      add(g, board(w, 0.035, d, "x"), kit.wood(), 0, h - 0.018, 0);
      add(g, board(0.4, 0.13, d - 0.08, "x"), kit.wood("walnut"), w / 2 - 0.26, h - 0.1, 0);
      legs(w, d, h - 0.035, kit.black(), 0.016);
      add(g, new THREE.CylinderGeometry(0.08, 0.08, 0.015, 28), kit.brass(), -w / 2 + 0.18, h + 0.008, -d * 0.2);
      add(g, new THREE.CylinderGeometry(0.008, 0.008, 0.36, 10), kit.brass(), -w / 2 + 0.18, h + 0.19, -d * 0.2);
      add(g, new THREE.CylinderGeometry(0.07, 0.11, 0.13, 28, 1, true), white, -w / 2 + 0.18, h + 0.4, -d * 0.2);
      break;

    case "wardrobe": {
      const doors = Math.max(2, Math.round(w / 0.55)), each = w / doors, wood = kit.wood();
      add(g, board(w, h, d - 0.03, "y"), wood, 0, h / 2, -0.015);
      for (let i = 0; i < doors; i++) {
        const x = -w / 2 + each * (i + 0.5), z = d / 2 - 0.018;
        if (style === "gloss") {
          const glass = i === doors - 1;
          add(g, board(each - 0.008, h - 0.1, 0.02), glass ? kit.mirror() : kit.gloss(kit.c.daylight), x, h / 2 + 0.03, z);
        } else {
          add(g, board(each - 0.008, h - 0.1, 0.018), wood, x, h / 2 + 0.03, z);
          if (i % 2 === 0) fluted(x, h / 2 + 0.03, z + 0.014, each - 0.05, h - 0.14, wood);
        }
        add(g, board(0.014, 0.5, 0.02), kit.brass(), x + (i % 2 ? -1 : 1) * (each / 2 - 0.045), h * 0.5, z + 0.026);
      }
      add(g, board(w, 0.07, d - 0.06), kit.black(), 0, 0.035, -0.03);
      break;
    }

    case "tvUnit": {
      const wall = -d / 2;
      if (isModel(item.type, style)) place(style, w, h, d);
      else {
        const body = kit.paint(shade(hex, 0.8), 0.5), y = 0.14 + (h - 0.14) / 2;
        add(g, board(w, h - 0.14, d, "x", 0.05), body, 0, y, 0);
        for (const s of [-1, 1]) fluted(s * w * 0.31, y, d / 2 + 0.004, w * 0.3, h - 0.2, body);
        add(g, board(w * 0.28, h - 0.2, 0.012), kit.gloss(kit.c.black), 0, y, d / 2 + 0.002);
        legs(w, d, 0.14, kit.wood("walnut"), 0.02, 0.09);
        if (onWall) {
          // The panel on the wall behind the TV, with a strip of light below it.
          add(g, board(w * 0.98, 1.3, 0.03), kit.wood(), 0, 1.36, wall + 0.015);
          const n = 3, each = (w * 0.7) / n;
          for (let i = 0; i < n; i++) add(g, board(each - 0.005, 1.22, 0.03, "y", 0.004), kit.marble(), i * each - w * 0.47 + each / 2, 1.36, wall + 0.04);
          // A tall cupboard with a door of black glass.
          add(g, board(w * 0.24, 1.36, 0.26), kit.wood(), w * 0.36, 1.4, wall + 0.14);
          add(g, board(w * 0.24, 1.36, 0.014), kit.gloss(kit.c.black), w * 0.36, 1.4, wall + 0.278);
          add(g, board(w * 0.94, 0.012, 0.02), kit.glow(), 0, 0.7, wall + 0.03);
        }
      }
      const side = onWall && !isModel(item.type, style) ? -w * 0.12 : 0, tw = Math.min(w * (side ? 0.62 : 0.74), 1.45), th = tw * 0.565;
      const high = onWall ? 1.36 : h + 0.07 + th / 2, back = onWall ? wall + 0.08 : 0;
      add(g, board(tw, th, 0.035, "x", 0.008), kit.black(), side, high, back);
      add(g, new THREE.PlaneGeometry(tw - 0.02, th - 0.02), kit.gloss(kit.c.black), side, high, back + 0.019);
      if (!onWall) add(g, board(tw * 0.4, 0.07, 0.16, "x"), kit.black(), 0, h + 0.035, 0);
      vase(-w * 0.42, h, 0.05, 0.3);
      add(g, board(0.26, 0.03, 0.19, "x"), kit.paint(kit.c.daylight), w * 0.24, h + 0.015, 0, [0, 0.2, 0]);
      add(g, new THREE.CylinderGeometry(0.045, 0.04, 0.09, 24), kit.paint(kit.c.custom, 0.4), w * 0.24, h + 0.075, 0);
      break;
    }

    case "kitchenCounter": {
      const top = Math.min(h, 0.9), doors = Math.max(2, Math.round(w / 0.6)), each = w / doors;
      const front = kit.gloss(kit.c.wall);
      add(g, board(w, top - 0.14, d - 0.05), front, 0, 0.1 + (top - 0.14) / 2, -0.025);
      add(g, board(w, 0.1, d - 0.1), kit.black(), 0, 0.05, -0.05);
      for (let i = 0; i < doors; i++) {
        const x = -w / 2 + each * (i + 0.5);
        add(g, board(each - 0.006, top - 0.19, 0.02), i % 3 === 1 ? kit.wood() : front, x, 0.1 + (top - 0.19) / 2, d / 2 - 0.02);
        add(g, board(each * 0.5, 0.012, 0.02), kit.brass(), x, top - 0.13, d / 2);
      }
      add(g, board(w, 0.035, d, "x", 0.008), kit.marble(), 0, top - 0.018, 0);
      add(g, board(w, 0.5, 0.015, "x"), kit.marble(), 0, top + 0.25, -d / 2 + 0.008);
      add(g, board(0.54, 0.008, d * 0.62), kit.steel(), -w * 0.25, top + 0.002, 0.02);
      add(g, board(0.46, 0.01, d * 0.5), kit.black(), -w * 0.25, top + 0.003, 0.02);
      add(g, new THREE.CylinderGeometry(0.014, 0.018, 0.24, 14), kit.steel(), -w * 0.25, top + 0.12, -d * 0.34);
      add(g, new THREE.TorusGeometry(0.08, 0.011, 10, 24, Math.PI), kit.steel(), -w * 0.25, top + 0.24, -d * 0.34 + 0.08, [0, Math.PI / 2, 0]);
      add(g, board(0.6, 0.012, d * 0.8), kit.gloss(kit.c.black), w * 0.25, top + 0.006, 0);
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) add(g, new THREE.TorusGeometry(0.07, 0.004, 6, 28), kit.steel(), w * 0.25 + sx * 0.15, top + 0.014, sz * 0.12, [Math.PI / 2, 0, 0]);
      if (h > 1.8) {
        const low = 1.45;
        for (let i = 0; i < doors; i++) add(g, board(each - 0.006, h - low, 0.34), kit.wood(), -w / 2 + each * (i + 0.5), (h + low) / 2, -d / 2 + 0.17);
        add(g, board(w - 0.06, 0.012, 0.02), kit.glow(), 0, low - 0.008, -d / 2 + 0.2);
      }
      break;
    }

    case "toilet": {
      const china = kit.gloss(kit.c.daylight);
      add(g, cushion(w * 0.92, 0.36, d * 0.78, 0.17, 0), china, 0, 0.2, d * 0.1);
      add(g, cushion(w * 0.94, 0.045, d * 0.76, 0.02, 0), china, 0, 0.41, d * 0.11);
      add(g, cushion(w, 0.4, 0.17, 0.04, 0), china, 0, h - 0.2, -d / 2 + 0.09);
      add(g, new THREE.CylinderGeometry(0.022, 0.022, 0.01, 20), kit.steel(), 0, h + 0.004, -d / 2 + 0.09);
      break;
    }
    case "basin":
      add(g, board(w, 0.36, d - 0.02, "x"), kit.wood(), 0, h - 0.27, 0);
      add(g, board(w + 0.02, 0.03, d, "x"), kit.marble(), 0, h - 0.075, 0);
      add(g, cushion(w * 0.78, 0.12, d * 0.72, 0.055, 0), kit.gloss(kit.c.daylight), 0, h, 0.02);
      add(g, new THREE.CylinderGeometry(0.012, 0.014, 0.22, 12), kit.brass(), 0, h + 0.04, -d * 0.38);
      add(g, board(0.018, 0.016, 0.13), kit.brass(), 0, h + 0.15, -d * 0.38 + 0.055);
      add(g, new THREE.CylinderGeometry(0.3, 0.3, 0.02, 48), kit.brass(), 0, 1.55, -d / 2 + 0.012, [Math.PI / 2, 0, 0]);
      add(g, new THREE.CylinderGeometry(0.285, 0.285, 0.022, 48), kit.mirror(), 0, 1.55, -d / 2 + 0.014, [Math.PI / 2, 0, 0]);
      break;
    case "shower":
      add(g, board(w, 0.05, d), kit.gloss(kit.c.daylight), 0, 0.025, 0);
      add(g, board(0.012, h - 0.05, d), kit.glass(), w / 2 - 0.01, h / 2, 0).castShadow = false;
      add(g, board(0.02, h - 0.3, 0.02), kit.brass(), 0, h / 2 + 0.1, -d / 2 + 0.03);
      add(g, board(0.02, 0.02, 0.26), kit.brass(), 0, h - 0.04, -d / 2 + 0.15);
      add(g, new THREE.CylinderGeometry(0.11, 0.11, 0.014, 32), kit.brass(), 0, h - 0.06, -d / 2 + 0.28);
      break;

    case "plant": place("plant", w, h, d); break;
    case "rug":
      if (style === "pattern") {
        const mat = add(g, board(w, 0.012, d, "x", 0.005), kit.pattern(shade(hex, 0.8)), 0, 0.01, 0), p = mat.geometry.attributes.position;
        // One drawing over the whole rug, from corner to corner.
        for (let i = 0; i < p.count; i++) mat.geometry.attributes.uv.setXY(i, p.getX(i) / w + 0.5, p.getZ(i) / d + 0.5);
        break;
      }
      const border = style === "border";
      add(g, board(w, border ? 0.012 : 0.02, d, "x", 0.005), border ? kit.fabric(shade(hex, 1.22)) : kit.worn(shade(mix(hex, kit.c.outside, 0.5), 0.88)), 0, border ? 0.01 : 0.013, 0);
      if (style === "border") add(g, board(w - 0.24, 0.013, d - 0.24, "x", 0.005), white, 0, 0.012, 0);
      break;
    case "floorLamp":
      add(g, new THREE.CylinderGeometry(w * 0.36, w * 0.38, 0.025, 40), kit.black(), 0, 0.013, 0);
      add(g, new THREE.CylinderGeometry(0.01, 0.01, h - 0.2, 12), kit.brass(), 0, h / 2 - 0.08, 0);
      add(g, new THREE.CylinderGeometry(w * 0.38, w * 0.5, 0.28, 40, 1, true), kit.glow(0.75, "shade", { color: kit.c.daylight, roughness: 1, side: THREE.DoubleSide }), 0, h - 0.14, 0);
      break;
    case "custom":
      add(g, board(w, h, d, "y", 0.02), kit.paint(kit.c.custom), 0, h / 2, 0);
      break;
  }

  // Furniture with legs still darkens the floor below it. A flat rug does not.
  if (item.type !== "rug" && item.type !== "hangingLamp") {
    const dark = add(g, new THREE.PlaneGeometry(w + 0.16, d + 0.16), kit.contact(), 0, item.type === "coffeeTable" ? 0.022 : 0.006, 0, [-Math.PI / 2, 0, 0]);
    dark.castShadow = dark.receiveShadow = false;
    dark.userData.effect = true;
  }
  return g;
}

/** A dining chair with a round back. The back is at -z. */
function chair(kit: Kit, soft: THREE.Material, wood: THREE.Material) {
  const g = new THREE.Group();
  add(g, cushion(0.46, 0.09, 0.44, 0.04, 0.015), soft, 0, 0.45, 0);
  const ring = new THREE.Shape();
  ring.absarc(0, 0, 0.25, Math.PI * 0.04, Math.PI * 0.96, false);
  ring.absarc(0, 0, 0.205, Math.PI * 0.96, Math.PI * 0.04, true);
  const back = new THREE.ExtrudeGeometry(ring, { depth: 0.27, bevelSize: 0.012, bevelThickness: 0.02, bevelSegments: 4, curveSegments: 28 });
  add(g, back, soft, 0, 0.5, 0.02, [-Math.PI / 2, 0, 0]);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) add(g, new THREE.CylinderGeometry(0.017, 0.011, 0.42, 12), wood, sx * 0.18, 0.21, sz * 0.17, [sz * -0.06, 0, sx * 0.06]);
  return g;
}
