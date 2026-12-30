import { disposeModelParts } from '../../../assets/modelParts.js';
import * as THREE from 'three/webgpu';
import { createProceduralObjectLodParts } from '../../../workshop/ProceduralAssetManager.js';
import { createProceduralWorkshopComponentParts } from '../../../workshop/ProceduralWorkshopComponentParts.js';
import { createArchitecturalOcclusionField } from './ArchitecturalOcclusionField.js';
import { evaluateHouseLod, needsHouseLod, packedTriangleCount } from './SettlementHouseLod.js';
import { formBuilding } from '../formed/formBuilding.js';
import { buildingRecipe } from '../SettlementBuildingCatalog.js';

/**
 * A pooled settlement mesh as plain typed arrays.
 *
 * Generating a house takes ~0.1 s, which is a visibly dropped frame every time
 * a new variant comes into range. This is the part of that work with no GPU in
 * it — the workshop's geometry — reduced to transferable buffers, so it can run
 * in a worker (settlementGenerator.js) and the main thread only uploads the
 * result. The same function serves the synchronous fallback, so there is one
 * mesh format and one install path whether or not a worker exists.
 */

function slotOf(part) {
  return part.material?.userData?.workshopSlot ?? 'stone';
}

function cavityAttribute(positions, normals, field) {
  const ao = new Float32Array(positions.length / 3).fill(1);
  if (!field || !normals) return ao;
  for (let i = 0; i < ao.length; i += 1) {
    const offset = i * 3;
    ao[i] = field.sample(positions[offset], positions[offset + 1], positions[offset + 2],
      normals[offset], normals[offset + 1], normals[offset + 2]);
  }
  return ao;
}

function bakePackedParts(parts, transfer) {
  const field = createArchitecturalOcclusionField(parts);
  for (const part of parts) {
    const ao = cavityAttribute(part.attributes.position.array, part.attributes.normal?.array, field);
    part.attributes.bakedAo = { array: ao, itemSize: 1, normalized: false };
    transfer.add(ao.buffer);
  }
}

/** A cavity visibility estimate; configurable eave and foot shading stays in the material. */
export function bakeArchitecturalVertexAo(geometry) {
  const positions = geometry.getAttribute('position');
  if (!positions?.count) return null;
  const field = createArchitecturalOcclusionField([{ slot: 'stone', attributes: geometry.attributes, index: geometry.index?.array }]);
  const ao = cavityAttribute(positions.array, geometry.getAttribute('normal')?.array, field);
  geometry.setAttribute('bakedAo', new THREE.BufferAttribute(ao, 1));
  return ao;
}

const IDENTITY_MATRIX = new THREE.Matrix4();

function pack(part, transfer) {
  // Bake the part's matrix in: instances are placed whole.
  const geometry = !part.matrix || part.matrix.equals(IDENTITY_MATRIX) ? part.geometry : part.geometry.clone().applyMatrix4(part.matrix);
  const attributes = {};
  for (const [name, attribute] of Object.entries(geometry.attributes)) {
    attributes[name] = { array: attribute.array, itemSize: attribute.itemSize, normalized: attribute.normalized };
    transfer.add(attribute.array.buffer);
  }
  const index = geometry.index?.array ?? null;
  if (index) transfer.add(index.buffer);
  if (geometry !== part.geometry) geometry.dispose();
  return { slot: slotOf(part), attributes, index };
}

/** A formed building in its near and far tiers: both are drawn from the same form, so no reduction has to be checked. */
function formMeshData(recipe) {
  const transfer = new Set();
  const [near, far] = [true, false].map((fine) => formBuilding(recipe, fine));
  for (const parts of [near, far]) {
    for (const { attributes, index } of parts) for (const { buffer } of [index, ...Object.values(attributes).map(({ array }) => array)]) transfer.add(buffer);
    bakePackedParts(parts, transfer);
  }
  return { data: { archetype: recipe.archetype, near, far, houseLod: null }, transfer: [...transfer] };
}

/**
 * @param {object} recipe a finished one (`buildingRecipe`)
 * @returns {{ data: { archetype: string, near: object[], far: ?object[] }, transfer: ArrayBuffer[] }}
 *   `far` is a validated reduced-detail tier, or null when reduction is unsafe.
 */
export function buildRecipeMeshData(recipe) {
  if (recipe.archetype === 'formed') return formMeshData(recipe);
  const nearParts = createProceduralWorkshopComponentParts(recipe);
  const transfer = new Set();
  let lod = null;
  let houseCoarse = [];
  let houseLod = null;
  try {
    const near = nearParts.map((part) => pack(part, transfer));
    bakePackedParts(near, transfer);
    let far = null;
    if (recipe.archetype === 'house' && needsHouseLod(near)) {
      try {
        houseCoarse = createProceduralWorkshopComponentParts({ ...recipe, detail: 1 });
        const candidateTransfer = new Set();
        const candidate = houseCoarse.map((part) => pack(part, candidateTransfer));
        houseLod = evaluateHouseLod(near, candidate);
        if (houseLod.accepted) {
          bakePackedParts(candidate, candidateTransfer);
          far = candidate;
          for (const buffer of candidateTransfer) transfer.add(buffer);
        }
      } catch (error) {
        houseLod = { accepted: false, reason: 'generation-failed', nearTriangles: packedTriangleCount(near), farTriangles: 0 };
        console.warn(`Settlement house LOD generation failed for ${recipe.variant ?? recipe.archetype} (seed ${recipe.seed}); retaining full geometry.`, error);
      }
    } else if (recipe.archetype !== 'house' && recipe.archetype !== 'prop') {
      lod = createProceduralObjectLodParts({ recipe }, nearParts, {});
      if (lod) {
        far = lod.shell.map((part) => pack(part, transfer));
        bakePackedParts(far, transfer);
      }
    }
    return { data: { archetype: recipe.archetype, near, far, houseLod }, transfer: [...transfer] };
  } finally {
    disposeModelParts([...nearParts, ...houseCoarse, ...(lod?.coarse ?? []), ...(lod?.shell ?? [])]);
  }
}

/** The same for a pooled variant, by the names a town knows it by: `style` from SettlementProfile, a kind and its variant. */
export const buildSettlementMeshData = (style, kind, variant, architecture = null) => buildRecipeMeshData(buildingRecipe(style, kind, variant, { architecture }));
