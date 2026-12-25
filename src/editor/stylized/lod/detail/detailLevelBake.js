/**
 * What the offline bake (`scripts/bake-detail-levels.mjs`) and the game must agree on.
 * A level is a second index over the plant's own vertices, so it costs indices only.
 */

/** Bump when the bake would produce something else for the same plant. */
export const DETAIL_LEVEL_VERSION = 1;
export const DETAIL_LEVEL_MANIFEST = 'assets/ground/detail-levels.json';
export const DETAIL_LEVEL_DATA = 'assets/ground/detail-levels.bin.gz';

/** Metres each level may move the surface: under a pixel from about 2, 5 and 12 m at 1080p. */
export const DETAIL_LEVEL_ERRORS = Object.freeze([0.0025, 0.006, 0.015]);
/** A plant thinned below this share of its leaf area reads as a thinner plant, however small the error. */
export const DETAIL_LEVEL_MIN_AREA = 0.97;
/** What a unit of normal, vertex colour and texture coordinate counts for against the plant's size. */
export const DETAIL_LEVEL_WEIGHTS = Object.freeze({ normal: 0.2, color: 0.1, uv: 0.1 });
/** A level that saves less than this over the one before it is not worth a draw. */
export const DETAIL_LEVEL_MIN_SAVING = 0.25;
const SAMPLES = 16;
const POSITION_TOLERANCE = 1e-4;

export function detailLevelSettings() {
  return JSON.stringify([DETAIL_LEVEL_VERSION, DETAIL_LEVEL_ERRORS, DETAIL_LEVEL_MIN_AREA, DETAIL_LEVEL_WEIGHTS, DETAIL_LEVEL_MIN_SAVING]);
}

function indexHash(array) {
  let hash = 0x811c9dc5;
  for (let index = 0; index < array.length; index++) hash = Math.imul(hash ^ array[index], 0x01000193);
  return hash >>> 0;
}

/** Vertices spread over the whole plant, by position in the buffer. */
const sampledVertex = (sample, count) => Math.floor(sample * (count - 1) / (SAMPLES - 1));

/**
 * Identifies the geometry a level was baked from. Positions are compared with a tolerance:
 * Node and the browser may round the sines that place a leaf differently in the last bit.
 */
export function detailFingerprint(geometry) {
  const { position } = geometry.attributes, samples = [];
  for (let sample = 0; sample < SAMPLES; sample++) {
    const vertex = sampledVertex(sample, position.count);
    samples.push(position.getX(vertex), position.getY(vertex), position.getZ(vertex));
  }
  return { vertices: position.count, indices: geometry.index.count, indexHash: indexHash(geometry.index.array),
    samples: samples.map(value => Number(value.toFixed(6))) };
}

export function matchesFingerprint(geometry, baked) {
  if (!geometry.index || !geometry.attributes.position) return false;
  const own = detailFingerprint(geometry);
  return own.vertices === baked.vertices && own.indices === baked.indices && own.indexHash === baked.indexHash
    && own.samples.length === baked.samples?.length
    && own.samples.every((value, index) => Math.abs(value - baked.samples[index]) <= POSITION_TOLERANCE);
}

/** Surface area of the triangles `indices` names. */
export function triangleArea(positions, indices) {
  let area = 0;
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i] * 3, b = indices[i + 1] * 3, c = indices[i + 2] * 3;
    const ux = positions[b] - positions[a], uy = positions[b + 1] - positions[a + 1], uz = positions[b + 2] - positions[a + 2];
    const vx = positions[c] - positions[a], vy = positions[c + 1] - positions[a + 1], vz = positions[c + 2] - positions[a + 2];
    area += Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / 2;
  }
  return area;
}
