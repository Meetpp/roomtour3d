import { Color, DoubleSide, type Material, MeshBasicMaterial, MeshLambertMaterial, MeshStandardMaterial, type Texture } from "three";
import type { Surface } from "./geometry";
import { makeTextures } from "./textures";

const NAMES = ["off-white", "charcoal", "olive", "sand", "taupe", "stone", "lamp", "dusk", "night", "sky", "haze", "sunset", "leaf"] as const;
export type Brand = Record<(typeof NAMES)[number], Color>;

/** The brand colours, read from globals.css. This file holds no colour of its own (DESIGN.md section 10). */
export function readBrand(): Brand {
  const style = getComputedStyle(document.documentElement);
  return Object.fromEntries(
    NAMES.map((name) => [name, new Color(style.getPropertyValue(`--brand-${name}`).trim())]),
  ) as Brand;
}

export const mix = (a: Color, b: Color, amount: number) => a.clone().lerp(b, amount);

export type SceneMaterials = Record<Surface, Material> & { lawn: Material; leaf: Material; grass: Material; bark: Material };

export function makeMaterials(brand: Brand): SceneMaterials {
  const t = makeTextures();
  const solid = (color: Color, roughness: number, map?: Texture, bump = 0) =>
    new MeshStandardMaterial({ color, roughness, ...(map && { map }), ...(map && bump && { bumpMap: map, bumpScale: bump }) });
  /** A surface inside the house. It carries a little lamp light of its own, so the windows glow. */
  const indoor = (material: MeshStandardMaterial, glow: number) => {
    material.emissive = mix(brand.lamp, material.color, 0.25);
    material.emissiveMap = material.map;
    material.emissiveIntensity = glow;
    material.userData.glow = glow;
    return material;
  };

  /** A surface that shines and gets darker in the rain. */
  const outdoor = (material: MeshStandardMaterial) => {
    material.userData.dry = { color: material.color.clone(), roughness: material.roughness };
    return material;
  };

  return {
    linen: indoor(solid(mix(brand["off-white"], brand.sand, 0.25), 1, t.cloth, 0.5), 0.2),
    olive: indoor(solid(brand.olive, 1, t.cloth, 0.5), 0.16),
    walnut: indoor(solid(mix(brand.taupe, brand.charcoal, 0.45), 0.45, t.oak, 0.4), 0.14),
    ceramic: indoor(solid(brand["off-white"], 0.25), 0.2),
    cabinet: indoor(solid(mix(brand.olive, brand.charcoal, 0.2), 0.55), 0.16),
    rug: indoor(solid(mix(brand.sand, brand["off-white"], 0.35), 1, t.cloth, 0.5), 0.18),
    plaster: indoor(solid(brand["off-white"], 0.95, t.plaster), 0.42),
    oak: indoor(solid(brand.taupe, 0.5, t.oak, 0.6), 0.22),
    tile: indoor(solid(brand.stone, 0.3, t.paving), 0.25),
    fabric: indoor(solid(brand.sand, 1, t.cloth, 0.5), 0.4),
    render: solid(brand["off-white"], 0.9, t.plaster, 0.4),
    stone: solid(brand.sand, 0.85, t.stone, 2),
    wood: solid(mix(brand.taupe, brand.lamp, 0.22), 0.6, t.wood, 2),
    deck: outdoor(solid(mix(brand.taupe, brand.charcoal, 0.25), 0.65, t.wood, 1.5)),
    slab: solid(brand.stone, 0.85, t.slab, 0.3),
    paving: outdoor(solid(mix(brand.stone, brand.taupe, 0.35), 0.75, t.paving, 1)),
    metal: solid(brand.charcoal, 0.4),
    asphalt: outdoor(solid(mix(brand.charcoal, brand.night, 0.4), 0.9, t.rough, 1)),
    marking: solid(brand.stone, 0.9),
    far: solid(mix(brand.charcoal, brand.taupe, 0.6), 1),
    farLight: new MeshBasicMaterial({ color: mix(brand.lamp, brand.charcoal, 0.45) }),
    lamp: new MeshBasicMaterial({ color: mix(brand.lamp, brand["off-white"], 0.45), toneMapped: false }),
    glass: new MeshStandardMaterial({
      color: brand.dusk, roughness: 0.03, metalness: 0.4, transparent: true, opacity: 0.2, envMapIntensity: 2.5, depthWrite: false,
    }),
    water: new MeshStandardMaterial({
      color: mix(brand.dusk, brand.night, 0.55), roughness: 0.06, metalness: 0.55, envMapIntensity: 2,
    }),
    // Plants cover many pixels, so they get the cheaper material.
    lawn: new MeshLambertMaterial({ color: mix(mix(brand.leaf, brand.olive, 0.5), brand.charcoal, 0.25), map: t.lawn }),
    grass: new MeshLambertMaterial({ color: mix(brand.leaf, brand.olive, 0.5), side: DoubleSide }),
    leaf: new MeshLambertMaterial({ color: mix(brand.leaf, brand.sand, 0.1), map: t.leaf, alphaTest: 0.5, side: DoubleSide }),
    bark: solid(mix(brand.taupe, brand.charcoal, 0.6), 1, t.rough, 2),
  };
}
