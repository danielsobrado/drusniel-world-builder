import * as THREE from 'three/webgpu';
import { createProceduralObjectLodParts } from '../../../workshop/ProceduralAssetManager.js';
import { createProceduralWorkshopComponentParts } from '../../../workshop/ProceduralWorkshopComponentParts.js';
import { buildingRecipe } from '../SettlementBuildingCatalog.js';

/**
 * A pooled settlement mesh as plain typed arrays.
 *
 * Generating a house takes ~0.1 s, which is a visibly dropped frame every time
 * a new variant comes into range. This is the part of that work with no GPU in
 * it — the workshop's geometry — reduced to transferable buffers, so it can run
 * in a worker (settlementMesh.worker.js) and the main thread only uploads the
 * result. The same function serves the synchronous fallback, so there is one
 * mesh format and one install path whether or not a worker exists.
 */

function slotOf(part) {
  return part.material?.userData?.workshopSlot ?? 'stone';
}

function clamp01(v) {
  return v < 0 ? 0 : (v > 1 ? 1 : v);
}

/**
 * Precomputes static per-vertex architectural cavity, eave-overhang, and
 * ground-foot AO in the mesh worker (zero main-thread or extra GPU pass cost).
 */
export function bakeArchitecturalVertexAo(geometry) {
  const pos = geometry.getAttribute('position');
  if (!pos || pos.count === 0) return null;
  const norm = geometry.getAttribute('normal');
  geometry.computeBoundingBox();
  const box = geometry.boundingBox;
  const ao = new Float32Array(pos.count);
  for (let i = 0; i < pos.count; i += 1) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const ny = norm ? norm.getY(i) : 0;
    // 1. Under-eave / overhang underside darkening.
    const eave = clamp01((-ny - 0.15) / 0.65) * 0.32;
    // 2. Foundation-foot ground-contact occlusion.
    const foot = (1 - clamp01(y / 0.65)) * 0.22;
    // 3. Horizontal recess cavity occlusion (recessed windows, door alcoves, timber reveals).
    let cavity = 0;
    if (box) {
      const distX = Math.min(x - box.min.x, box.max.x - x);
      const distZ = Math.min(z - box.min.z, box.max.z - z);
      const inset = Math.min(distX, distZ);
      const nearWallHeight = y > 0.3 && y < box.max.y * 0.78 ? 1 : 0;
      cavity = nearWallHeight * clamp01((inset - 0.14) / 0.42) * 0.22;
    }
    ao[i] = Math.max(0.42, (1 - eave) * (1 - foot) * (1 - cavity));
  }
  geometry.setAttribute('bakedAo', new THREE.BufferAttribute(ao, 1));
  return ao;
}

function pack(part, transfer) {
  // Bake the part's matrix in: instances are placed whole.
  const geometry = part.geometry.clone().applyMatrix4(part.matrix);
  bakeArchitecturalVertexAo(geometry);
  const attributes = {};
  for (const [name, attribute] of Object.entries(geometry.attributes)) {
    attributes[name] = { array: attribute.array, itemSize: attribute.itemSize, normalized: attribute.normalized };
    transfer.add(attribute.array.buffer);
  }
  const index = geometry.index?.array ?? null;
  if (index) transfer.add(index.buffer);
  return { slot: slotOf(part), attributes, index };
}

/**
 * @param {object} style a settlement style (SettlementProfile)
 * @param {string} kind
 * @param {number} variant
 * @returns {{ data: { archetype: string, near: object[], far: ?object[] }, transfer: ArrayBuffer[] }}
 *   `far` is set only for masonry, whose far tier is a second generation pass;
 *   a house's far tier is a subset of its near parts and is chosen at install.
 */
export function buildSettlementMeshData(style, kind, variant, architecture = null) {
  const recipe = buildingRecipe(style, kind, variant, { architecture });
  const nearParts = createProceduralWorkshopComponentParts(recipe);
  const transfer = new Set();
  let lod = null;
  try {
    const near = nearParts.map((part) => pack(part, transfer));
    let far = null;
    if (recipe.archetype !== 'house' && recipe.archetype !== 'prop') {
      lod = createProceduralObjectLodParts({ recipe }, nearParts, {});
      if (lod) far = lod.shell.map((part) => pack(part, transfer));
    }
    return { data: { archetype: recipe.archetype, near, far }, transfer: [...transfer] };
  } finally {
    for (const part of new Set([...nearParts, ...(lod?.coarse ?? []), ...(lod?.shell ?? [])])) part.geometry.dispose();
  }
}
