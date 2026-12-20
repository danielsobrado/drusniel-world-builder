// P2 on the town kit (docs/plans/visual-realism/03-surface-shading-2026-12-20.md): the baked
// P1 recipe a kit row resolves to adds macro pigment, gain, roughness, occlusion and relief
// at the textured-host share, in a stable town-space projection. Only near tiers with
// resident planes build it; without them the kit graph is unchanged.
import * as THREE from 'three/webgpu';
import { float, normalize, transformNormalToView, uniformArray, vec3 } from 'three/tsl';
import { sampleRealismSurfaceNode } from '../../render/realism/surface/realismSurfaceNodes.js';

/**
 * Everything a kit material needs from a ready library.
 * @param {import('../../render/realism/surface/RealismSurfaceLibrary.js').RealismSurfaceLibrary} library
 * @param {object} surfaceTable resolveSurfaceTable result
 * @param {object} recipes resolveRecipeTable result
 */
export function createTownKitRealism(library, surfaceTable, recipes) {
  if (!library?.ready) return null;
  return Object.freeze({
    resources: library.resources,
    revision: library.revision,
    table: surfaceTable,
    gainEncodeScale: library.gainEncodeScale,
    /** [layer, 1/repeat, weight, familyRoughness] for a kit material name. */
    rowFor(materialName) {
      const variant = surfaceTable.townKit[materialName] ?? null;
      const family = variant ? recipes.families[recipes.variants.find(v => v.id === variant).family] : null;
      return library.rowFor(variant, family?.roughness ?? 0, surfaceTable.texturedWeight);
    },
  });
}

export function townKitRealismRows(count) {
  return uniformArray(new Array(count).fill(0).map(() => new THREE.Vector4()), 'vec4');
}

/** Per-pixel realism terms for one kit row; `place` and `normal` are town-space. */
export function sampleTownKitRealism(realism, row, place, normal) {
  return sampleRealismSurfaceNode(realism.resources, { position: place, normal },
    { layer: row.x, invRepeat: row.y, weight: row.z, familyRoughness: row.w }, realism.table, realism.gainEncodeScale);
}

/** host*scale, capped at 1 except where the host itself was brighter. */
export function realismAlbedo(colour, sample) {
  return colour.mul(sample.albedoScale).min(colour.max(1));
}

export function realismRoughness(roughness, sample) {
  return roughness.add(sample.roughnessDelta).clamp(0.045, 1);
}

/** The town-space perturbation added to a view-space host normal, once. */
export function realismNormal(viewNormal, sample) {
  return normalize(viewNormal.add(transformNormalToView(sample.perturbation)));
}

/** Tangent detail for specular filtering: host detail plus the recipe's attenuated xy. */
export function realismFilterDetail(hostDetail, sample) {
  return hostDetail.add(vec3(sample.tangent.xy, float(0)));
}
