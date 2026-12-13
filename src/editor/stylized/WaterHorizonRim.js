import { Color, Vector2 } from 'three/webgpu';
import { abs, cameraPosition, length, max, modelWorldMatrix, positionGeometry, smoothstep, uniform, vec4 } from 'three/tsl';
import { createTerrainChunkDescriptor } from '../world/TerrainStreamingPlan.js';

/**
 * The resident water sheet ends where streaming stops, a few hundred metres out.
 * Seen from the shore that rim stood against the sky: a dark band whose swell
 * displacement scalloped its silhouette, stepping wherever an outer-ring chunk
 * was or was not loaded. Toward the edge of the square that is always resident
 * the swell flattens and the sea takes the horizon haze, so the sheet ends on a
 * level line in the sky's own colour, whichever outer chunks happen to be there.
 */
export const waterResidentCenter = uniform(new Vector2());
export const waterResidentHalfExtent = uniform(1e9);
export const waterHorizonColor = uniform(new Color('#91bfd9'));

/** Where across the resident half-width the rim starts to haze. */
export const WATER_RIM_START = 0.55;
/**
 * Where the swell starts and ends flattening, measured from the camera. From eye
 * height the storm crests between about 70 m and 150 m stood in a row of
 * identical domes against the haze, so the geometry is level by half the
 * resident width, well before the colour hazes; the normals keep the chop.
 */
export const WATER_RIM_FLATTEN = Object.freeze([0.1, 0.5]);
/**
 * The level the far sea settles at, as a share of the swell amplitude. A storm
 * swell crests above a beach-goer's eye, so a far sea levelled to its mean let
 * the nearer crests stand over it in a row of domes; levelled near their tops,
 * the near crests run into it instead.
 */
export const WATER_RIM_CREST_LEVEL = 0.8;

const smooth = (edge0, edge1, value) => {
  const t = Math.min(1, Math.max(0, (value - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
};

/** CPU mirror of `waterRimWeight`, for tests and probes. */
export function waterRimAmount(dx, dz, halfExtent, start = WATER_RIM_START) {
  return smooth(halfExtent * start, halfExtent, Math.max(Math.abs(dx), Math.abs(dz)));
}

/** Publishes the always-resident square round the focus chunk, in render space. */
export function updateWaterResidentRim({ focusChunk, chunkSize, tileSize, loadRadius, floatingOrigin, fogColor = null }) {
  const { centerWorldX, centerWorldZ } = createTerrainChunkDescriptor({ ...focusChunk, chunkSize, tileSize });
  const render = floatingOrigin ? floatingOrigin.toRender(centerWorldX, centerWorldZ) : { x: centerWorldX, z: centerWorldZ };
  waterResidentCenter.value.set(render.x, render.z);
  waterResidentHalfExtent.value = (loadRadius + 0.5) * chunkSize * tileSize;
  if (fogColor) waterHorizonColor.value.copy(fogColor);
}

// From the geometry, not positionWorld: the vertex stage displaces by these weights.
const undisplacedWorldXZ = (local = positionGeometry) => modelWorldMatrix.mul(vec4(local, 1)).xz;

const residentOffset = (local) => {
  const offset = abs(undisplacedWorldXZ(local).sub(waterResidentCenter));
  return max(offset.x, offset.y);
};

/** 0 inside, 1 on the edge of the resident square. Valid in either shader stage. */
export function waterRimWeight(start = WATER_RIM_START, local = positionGeometry) {
  return smoothstep(waterResidentHalfExtent.mul(start), waterResidentHalfExtent, residentOffset(local));
}

/** 0 near the camera, 1 wherever the resident edge could be: the swell's share left out. */
export function waterRimFlattenWeight(local = positionGeometry) {
  return smoothstep(waterResidentHalfExtent.mul(WATER_RIM_FLATTEN[0]), waterResidentHalfExtent.mul(WATER_RIM_FLATTEN[1]),
    length(undisplacedWorldXZ(local).sub(cameraPosition.xz)));
}

/** CPU mirror of `waterRimFlattenWeight`. */
export function waterRimFlattenAmount(cameraDistance, halfExtent) {
  return smooth(halfExtent * WATER_RIM_FLATTEN[0], halfExtent * WATER_RIM_FLATTEN[1], cameraDistance);
}
