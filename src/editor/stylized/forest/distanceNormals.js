import { closeControl, hierarchyOverride } from './closeFoliageSettings.js';
import { hierarchyNormal } from './closeNormals.js';
import { InterleavedBufferAttribute } from 'three';
import { cameraPosition, float, instanceIndex, instancedBufferAttribute, mix, modelWorldMatrix, select, smoothstep, storage, vec3, vec4 } from 'three/tsl';
import { markVegetationResponseConsumer, vegetationResponseEnabled, vegetationResponseUniform } from './vegetationResponse.js';

/**
 * Vegetation response V04: leaf, cluster and crown normals converge with distance
 * (docs/plans/vegetation/vegetation-lighting-and-motion-2026-12-18.md).
 *
 * Three directions in the same prototype space: the authored leaf normal, the cluster
 * (the existing puffed crown normal, or a shrub's lobe normal) and the crown envelope
 * without puff. The configured rows `normals.near|mid|far` give their weights at
 * `nearMetres|midMetres|farMetres` from the instance pivot, smoothstepped between and
 * clamped at the ends. The material's calibrated blend (its family softness and interior
 * seam protection) scales the cluster and crown shares once, and what it suppresses goes
 * back to the leaf. The result is normalized, falling back to the leaf on zero length, and
 * the existing normal transform runs once after it (Three's own, from `normalLocal`).
 */
const lerp3 = (a, b, t) => a.map((value, i) => value + (b[i] - value) * t);
const smooth = (edge0, edge1, x) => {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
};

/** CPU reference: [leaf, cluster, crown] weights at a pivot distance in render metres. */
export function distanceNormalWeightsCpu(normals, distance) {
  if (distance <= normals.midMetres) return lerp3(normals.near, normals.mid, smooth(normals.nearMetres, normals.midMetres, distance));
  return lerp3(normals.mid, normals.far, smooth(normals.midMetres, normals.farMetres, distance));
}

/** Softness scales the cluster and crown shares once; the rest returns to the leaf. */
export function softenedWeightsCpu([leaf, cluster, crown], softness) {
  const s = Math.min(1, Math.max(0, softness));
  return [leaf + (cluster + crown) * (1 - s), cluster * s, crown * s];
}

const normalizeCpu = (v, fallback) => {
  const length = Math.hypot(...v);
  return length > 1e-6 ? v.map(x => x / length) : fallback;
};

/** CPU reference of the blended normal. */
export function blendFoliageNormalCpu(leaf, cluster, crown, weights, softness = 1) {
  const [wl, wc, wk] = softenedWeightsCpu(weights, softness);
  return normalizeCpu([0, 1, 2].map(i => leaf[i] * wl + cluster[i] * wc + crown[i] * wk), leaf);
}

/** Whether V04 builds its graph; false keeps the original mix. */
export function distanceNormalsEnabled() {
  return hierarchyOverride() ?? vegetationResponseEnabled('V04');
}

/** Shader weights at a pivot distance, from the live rows. */
export function distanceNormalWeights(distance) {
  const u = (key) => vegetationResponseUniform(`normals.${key}`);
  const near = smoothstep(u('nearMetres'), u('midMetres'), distance);
  const far = smoothstep(u('midMetres'), u('farMetres'), distance);
  return select(distance.lessThanEqual(u('midMetres')), mix(u('near'), u('mid'), near), mix(u('mid'), u('far'), far));
}

/**
 * The instance pivot in world space: the instance's translation (read through a storage
 * binding when `instanceMatrix` is a `StorageInstancedBufferAttribute` so WebGPU never
 * binds the same GPU buffer as both vertex and storage or adds a 9th vertex buffer slot,
 * otherwise a column view of the interleaved matrix attribute), or the mesh's origin when
 * not instanced.
 */
export function instancePivotWorld(object) {
  if (object?.isInstancedMesh && object.instanceMatrix) {
    if (object.instanceMatrix.isStorageInstancedBufferAttribute || object.instanceMatrix.isStorageBufferAttribute) {
      const count = Math.max(object.instanceMatrix.count, 1);
      const localOrigin = storage(object.instanceMatrix, 'mat4', count).element(instanceIndex).mul(vec4(0, 0, 0, 1));
      return modelWorldMatrix.mul(vec4(localOrigin.xyz, 1)).xyz;
    }
    const translation = instancedBufferAttribute(new InterleavedBufferAttribute(object.instanceMatrix, 4, 12));
    return modelWorldMatrix.mul(vec4(translation.xyz, 1)).xyz;
  }
  return modelWorldMatrix.mul(vec4(0, 0, 0, 1)).xyz;
}

/** The blended local normal (vertex stage). */
export function blendFoliageNormal(leaf, cluster, crown, weights, softness) {
  const s = softness.clamp(0, 1);
  const wl = weights.x.add(weights.y.add(weights.z).mul(s.oneMinus()));
  const sum = leaf.mul(wl).add(cluster.mul(weights.y.mul(s))).add(crown.mul(weights.z.mul(s)));
  const length = sum.length();
  return select(length.greaterThan(1e-5), sum.div(length.max(1e-5)), leaf);
}

/**
 * Gives a crown or shrub material its crown envelope; the lighting model then blends the
 * three by distance. A no-op while V04 is off.
 */
export function applyDistanceNormals(material, crown, family) {
  if (!distanceNormalsEnabled() || !material.foliageShapeNormalNode || material.foliageCrownNormalNode) return material;
  if (vegetationResponseEnabled('V04')) markVegetationResponseConsumer('V04', family);
  material.foliageCrownNormalNode = crown;
  return material;
}

/** Both directions of the crossfade have complementary absolute coverage. */
export function atlasOverlapNodes(packedSnow, signedFade) {
  const paired = packedSnow.lessThan(0);
  return {
    snow: select(paired, packedSnow.negate().sub(1), packedSnow),
    progress: select(paired, signedFade.abs().clamp(0, 1).oneMinus(), float(0)),
  };
}

/** The atlas has no separate leaf detail. Redistribute it between the two available lobes. */
export function atlasCrownShare(weights) {
  const sum = weights.y.add(weights.z);
  return select(sum.greaterThan(1e-6), weights.z.div(sum.max(1e-6)), float(1));
}

export function atlasNormalShare(signedFade) {
  if (!distanceNormalsEnabled()) return null;
  if (vegetationResponseEnabled('V04')) markVegetationResponseConsumer('V04', 'treeImpostor');
  const config = closeControl('hierarchy')?.normals;
  if (config) return float(config.atlas[3]);
  return atlasCrownShare(mix(vegetationResponseUniform('normals.far'),
    vegetationResponseUniform('normals.impostor'), signedFade.abs().clamp(0, 1)));
}

export function handoffNormalWeights(weights, softness, progress) {
  const s = softness.clamp(0, 1);
  const cluster = weights.y.mul(s), crown = weights.z.mul(s);
  const live = vec3(cluster.add(crown).oneMinus(), cluster, crown);
  const share = atlasCrownShare(vegetationResponseUniform('normals.impostor'));
  return mix(live, vec3(0, share.oneMinus(), share), progress);
}

/** The local normal a V04 material takes in setupPosition before the instance transform. */
export function distanceBlendedNormal(material, leaf, object) {
  const distance = cameraPosition.distance(instancePivotWorld(object));
  const config = closeControl('hierarchy')?.normals;
  if (config) return hierarchyNormal(config, material, object, leaf, distance);
  const weights = distanceNormalWeights(distance);
  const softness = material.foliageNormalBlendNode ?? float(1);
  const progress = material.foliageHandoffNode;
  return blendFoliageNormal(leaf, material.foliageShapeNormalNode, material.foliageCrownNormalNode,
    progress ? handoffNormalWeights(weights, softness, progress) : weights, progress ? float(1) : softness);
}
