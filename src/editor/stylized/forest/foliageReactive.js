import {
  cameraNear, cameraProjectionMatrix, deltaTime, float, max, mix, mrt, positionView, screenSize, smoothstep, vec4,
} from 'three/tsl';
import { NodeMaterial } from 'three/webgpu';
import { MATERIAL_DATA_CATEGORIES, packMaterialDataNode } from '../../../render/postprocessing/PostProcessingMaterialData.js';
import { markVegetationResponseConsumer, vegetationResponseEnabled, vegetationResponseUniform } from './vegetationResponse.js';

/**
 * Vegetation response V09: foliage history stability (docs/plans/vegetation/vegetation-lighting-and-motion-2026-12-18.md).
 *
 * At the material data write, before the shared TAA resolve, foliage adjusts its own
 * reactive mask by how far its flutter moves on screen this frame:
 *
 *   flutterPixels = 2π · f · A · dt · projectionY · outputHeight / (2 · max(viewDepth, near))
 *   motion        = smoothstep(slowPixels, fastPixels, flutterPixels)
 *   reactive      = clamp(base + mix(-stillReduction, movingBoost, motion), 0, maxReactive)
 *
 * Camera velocity cannot capture vertex flutter, so this is an estimate in the material,
 * not a geometry pass; the resolve keeps its own velocity, depth and clip rejection. Only
 * materials with an explicit foliage category take it, through their own MRT `material`
 * output; every other mask stays as it was. Off: no MRT node is built.
 */
export const FOLIAGE_FLUTTER = Object.freeze({
  grass: Object.freeze({ frequencyHz: 0.8, amplitudeMetres: 0.06 }),
  crown: Object.freeze({ frequencyHz: 1.1, amplitudeMetres: 0.05 }),
  bush: Object.freeze({ frequencyHz: 0.9, amplitudeMetres: 0.04 }),
});
const FOLIAGE_CATEGORY = Object.freeze({
  grass: MATERIAL_DATA_CATEGORIES.GRASS,
  crown: MATERIAL_DATA_CATEGORIES.TREE_FOLIAGE,
  bush: MATERIAL_DATA_CATEGORIES.BUSH_FOLIAGE,
});

/** CPU reference of the on-screen flutter, in output pixels. */
export function flutterPixelsCpu({ frequencyHz, amplitudeMetres, dt, projectionY, outputHeight, viewDepth, near }) {
  return (2 * Math.PI * frequencyHz * amplitudeMetres * dt * projectionY * outputHeight) / (2 * Math.max(viewDepth, near));
}

const smooth = (edge0, edge1, x) => {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
};

/** CPU reference of the adjusted reactive mask. */
export function foliageReactiveCpu(base, flutterPixels, history) {
  const motion = smooth(history.slowPixels, history.fastPixels, flutterPixels);
  const adjust = -history.stillReduction + (history.movingBoost + history.stillReduction) * motion;
  return Math.min(history.maxReactive, Math.max(0, base + adjust));
}

/** The adjusted reactive node for a base mask node and a flutter. */
export function foliageReactiveNode(base, { frequencyHz, amplitudeMetres, coverage = null }) {
  const u = key => vegetationResponseUniform(`history.${key}`);
  const viewDepth = positionView.z.negate();
  const pixels = float(2 * Math.PI * frequencyHz * amplitudeMetres).mul(deltaTime)
    .mul(cameraProjectionMatrix.element(1).y).mul(screenSize.y)
    .div(max(viewDepth, cameraNear).mul(2));
  const motion = smoothstep(u('slowPixels'), u('fastPixels'), pixels);
  const reactive = base.add(mix(u('stillReduction').negate(), u('movingBoost'), motion)).clamp(0, u('maxReactive'));
  return coverage ? publicationReactive(reactive, coverage) : reactive;
}

/** Newly visible ranks trust less history. Retained ranks always have full coverage. */
export function publicationReactive(reactive, coverage) {
  return mix(vegetationResponseUniform('history.maxReactive'), reactive, coverage);
}

/**
 * Gives a foliage material its flutter-adjusted reactive mask. A no-op while V09 is off;
 * a material that already owns an MRT output keeps it and is counted as blocked.
 *
 * @param {object} material a NodeMaterial with its post-processing category assigned
 * @param {'grass'|'crown'|'bush'} family
 * @param {{frequencyHz?: number, amplitudeMetres?: number, coverage?: object}} [motion]
 */
export function applyFoliageReactiveResponse(material, family, motion = {}) {
  if (!vegetationResponseEnabled('V09')) return material;
  const flutter = FOLIAGE_FLUTTER[family];
  if (!flutter) throw new Error(`Foliage reactive response: unknown family ${family}.`);
  const category = material.userData?.postProcessingMaterialData;
  if (category !== FOLIAGE_CATEGORY[family]) {
    throw new Error(`Foliage reactive response: ${family} material has no ${family} post-processing category.`);
  }
  if (material.mrtNode) {
    applyFoliageReactiveResponse.blocked = (applyFoliageReactiveResponse.blocked ?? 0) + 1;
    return material;
  }
  markVegetationResponseConsumer('V09', family);
  const packed = packMaterialDataNode();
  const reactive = foliageReactiveNode(packed.y, { ...flutter, ...motion });
  material.mrtNode = mrt({ material: vec4(packed.x, reactive, packed.z, packed.w) });
  keepMrtToPassesWithMrt(material);
  return material;
}

/**
 * Three uses a material's own MRT as its whole output when the pass sets none: in a shadow,
 * reflection or probe pass the colour output vanished and the fragment struct came out empty
 * (`structures must have at least one member`, every grass, bush and leaf pipeline, native
 * run 2026-12-19). The reactive mask only belongs in passes that carry an MRT, so a material
 * holding one of these MRT nodes (clones included: they share the node) builds without it there.
 */
const passMrtOnly = new WeakSet();
let setupPatched = false;

export function keepMrtToPassesWithMrt(material) {
  if (material.mrtNode) passMrtOnly.add(material.mrtNode);
  if (setupPatched) return material;
  setupPatched = true;
  NodeMaterial.prototype.setup = setupWithPassMrt(NodeMaterial.prototype.setup);
  return material;
}

/** Wraps a material `setup`: a marked MRT node is withheld while the pass has no MRT. */
export function setupWithPassMrt(setup) {
  return function setupWithPassMrt(builder) {
    const own = this.mrtNode;
    if (!own || !passMrtOnly.has(own) || builder.renderer?.getMRT?.() !== null) return setup.call(this, builder);
    this.mrtNode = null;
    try { return setup.call(this, builder); } finally { this.mrtNode = own; }
  };
}
