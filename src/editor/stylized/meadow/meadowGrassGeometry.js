import { createMeadowSection, createSectionSelector, SECTION } from './meadowSections.js';
import * as THREE from 'three/webgpu';

/**
 * Meadow grass templates, ported from grass-test's `GrassGeometry.js`.
 *
 * Mesh variants share tile-local stems within each LOD band in a stable
 * low-discrepancy order (an R2 sequence), so *every prefix covers the tile* and a
 * lower band — which keeps the first N stems — keeps the same stems a nearer band
 * drew. That is what lets bands retire stems by rank without anything popping.
 *
 * The vertex shader applies each stem’s silhouette to the page mesh.
 *
 * Instance layout (tile-local metres):
 *  - `instancePosition` vec4: x, ground height, z, grass strength (0..1). The
 *    template holds (x, 0, z, 1); compaction writes the ground and strength.
 *  - `instanceRotation` vec2: sin, cos of the blade's facing.
 *  - `instanceData` vec4: shape id (or atlas cell for cards), stable rank, wind
 *    phase, variation.
 */
const HASH_X = 127.1;
const HASH_Y = 311.7;
const HASH_SCALE = 43758.5453123;
const TWO_PI = Math.PI * 2;
/** The R2 sequence's two irrational steps. */
const R2_X = 0.7548776662466927;
const R2_Z = 0.5698402909980532;
export const ATLAS_VARIANTS = 4;

function fract(value) {
  return value - Math.floor(value);
}

export function hash2d(x, y) {
  return fract(Math.sin(x * HASH_X + y * HASH_Y) * HASH_SCALE);
}

function gradientNoise2d(x, y) {
  const cellX = Math.floor(x);
  const cellY = Math.floor(y);
  const localX = x - cellX;
  const localY = y - cellY;
  const fadeX = localX * localX * (3 - 2 * localX);
  const fadeY = localY * localY * (3 - 2 * localY);
  const dotAt = (ox, oy) => {
    const angle = fract(Math.sin((cellX + ox) * HASH_X + (cellY + oy) * HASH_Y) * 43758.5453) * TWO_PI;
    return Math.cos(angle) * (localX - ox) + Math.sin(angle) * (localY - oy);
  };
  const top = dotAt(0, 0) + (dotAt(1, 0) - dotAt(0, 0)) * fadeX;
  const bottom = dotAt(0, 1) + (dotAt(1, 1) - dotAt(0, 1)) * fadeX;
  return top + (bottom - top) * fadeY + 0.5;
}

/** A blade of `detail` segments sharing vertices: 2·detail − 1 triangles. */
function createBladeTemplate(detail) {
  const segments = Math.max(1, Math.round(detail));
  return createMeadowSection(segments, 'ribbon');
}

/** Golden-angle step: spreads a clump's blades and facings evenly without a lattice. */
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));

/**
 * The clump mode's stem: `blades` copies of the blade, each vertex tagged with its
 * blade's `clumpBlade` (offset x, offset z in metres, turn in radians, seed 0..1).
 * The shader turns the offset with the stem's facing and adds the turn to it.
 */
export function createClumpTemplate(detail, blades, radius) {
  const blade = createBladeTemplate(detail);
  const vertices = blade.sides.length;
  const out = { positions: [], uvs: [], sides: [], indices: [], members: [] };
  for (let member = 0; member < blades; member += 1) {
    const angle = member * GOLDEN_ANGLE;
    const reach = radius * Math.sqrt((member + 0.5) / blades);
    const tag = [Math.cos(angle) * reach, Math.sin(angle) * reach, angle, fract(member * 0.6180339887 + 0.17)];
    out.positions.push(...blade.positions);
    out.uvs.push(...blade.uvs);
    out.sides.push(...blade.sides);
    for (let vertex = 0; vertex < vertices; vertex += 1) out.members.push(...tag);
    for (const index of blade.indices) out.indices.push(index + member * vertices);
  }
  return out;
}

/** A unit card standing on its base: the far clump. */
function createCardTemplate() {
  return {
    positions: [-0.5, 0, 0, 0.5, 0, 0, -0.5, 1, 0, 0.5, 1, 0],
    uvs: [0, 0, 1, 0, 0, 1, 1, 1],
    sides: [-1, 1, -1, 1],
    indices: [0, 1, 2, 2, 1, 3],
  };
}

/**
 * Stems for one tile, in stable order: stem i sits at the i-th point of the R2
 * sequence (with a hair of hash jitter so it is not a visible lattice).
 */
export function createStableInstances({ count, tileSize, cards = false }) {
  const position = new Float32Array(count * 4);
  const rotation = new Float32Array(count * 2);
  const data = new Float32Array(count * 4);
  for (let index = 0; index < count; index += 1) {
    const x = (fract(0.5 + (index + 1) * R2_X + (hash2d(index, 31) - 0.5) * 0.018) - 0.5) * tileSize;
    const z = (fract(0.5 + (index + 1) * R2_Z + (hash2d(index, 47) - 0.5) * 0.018) - 0.5) * tileSize;
    const angle = hash2d(index, 7) * TWO_PI;
    position.set([x, 0, z, 1], index * 4);
    rotation.set([Math.sin(angle), Math.cos(angle)], index * 2);
    data.set([
      cards ? Math.floor(hash2d(index, 11) * ATLAS_VARIANTS) : 0,
      index,
      gradientNoise2d(x * 0.2, z * 0.2) * TWO_PI,
      gradientNoise2d(x * (cards ? 0.1 : 0.3), z * (cards ? 0.1 : 0.3)),
    ], index * 4);
  }
  return { position, rotation, data, count };
}

/**
 * A band's template: the blade (or card) mesh plus the tile's stems as instance
 * attributes. `count` stems — the band's per-side count squared.
 *
 * @param {object} options
 * @param {number} options.detail blade segments (ignored for cards)
 * @param {number} options.count stems in one tile
 * @param {number} options.tileSize metres
 * @param {boolean} [options.cards]
 * @param {number[]} [options.lodDetails] segment counts in the three coarser bands
 * @param {number} [options.lodIndex] the template's band index
 * @param {{ blades: number, radius: number } | null} [options.clump] blades per stem (ignored for cards)
 */
export function createMeadowTemplate({
  detail, count, tileSize, cards = false, lodDetails = [], lodIndex = 0, clump = null, section = null, shared = null,
}) {
  const blades = !cards && clump?.blades > 1 ? clump.blades : 1;
  const mesh = cards ? createCardTemplate()
    : blades > 1 ? createClumpTemplate(detail, blades, clump.radius) : section ? createMeadowSection(detail, section) : createBladeTemplate(detail);

  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(mesh.positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(mesh.uvs, 2));
  // Pack the side and three target ring ratios in one vertex buffer.
  const profile = new Float32Array(mesh.sides.length * 4);
  for (let vertex = 0; vertex < mesh.sides.length; vertex++) {
    const tag = mesh.positions[vertex * 3 + 2];
    // Profile records the collapsed silhouette at the handoff.
    profile[vertex * 4] = tag === SECTION.fork ? 0
      : tag === SECTION.spine ? -1 : mesh.sides[vertex];
    let ratio = mesh.uvs[vertex * 2 + 1];
    if (tag === SECTION.leaflet || tag === SECTION.joint) {
      ratio = Math.ceil(ratio * detail) / detail;
    }
    for (let band = 0; band < 3; band++) {
      const segments = lodDetails[band];
      // Side vertices collapse onto lower side rings. Only the tip has a centre vertex.
      if (band >= lodIndex && segments && ratio < 1) {
        ratio = Math.min(Math.round(ratio * segments), segments - 1) / segments;
      }
      profile[vertex * 4 + 1 + band] = ratio;
    }
  }
  geometry.setAttribute('bladeProfile', new THREE.BufferAttribute(profile, 4));
  if (mesh.members) geometry.setAttribute('clumpBlade', new THREE.Float32BufferAttribute(mesh.members, 4));
  geometry.setIndex(mesh.indices);
  if (shared) {
    for (const name of ['instancePosition', 'instanceRotation', 'instanceData']) {
      geometry.setAttribute(name, shared.getAttribute(name));
    }
  } else {
    const instances = createStableInstances({ count, tileSize, cards });
    geometry.setAttribute('instancePosition', new THREE.InstancedBufferAttribute(instances.position, 4));
    geometry.setAttribute('instanceRotation', new THREE.InstancedBufferAttribute(instances.rotation, 2));
    geometry.setAttribute('instanceData', new THREE.InstancedBufferAttribute(instances.data, 4));
  }
  geometry.instanceCount = count;
  geometry.userData.meadow = { detail, count, tileSize, cards, blades, section: section ?? 'ribbon', triangles: mesh.indices.length / 3 };
  return geometry;
}

/** Keep worker input and prefix storage independent of the visible cross-section. */
export function createMeadowBandTemplate(settings, band, options) {
  if (!settings.geometry || settings.clump?.blades > 1) return createMeadowTemplate(options);
  if ((band === 'low' || band === 'veryLow') && settings.geometry.splitTips && options.detail >= 2) {
    return createMeadowTemplate({ ...options, section: 'fork' });
  }
  const template = createMeadowTemplate(options);
  if (band === 'high') {
    template.selectSection = createSectionSelector(settings, (section, detail) =>
      createMeadowTemplate({ ...options, section, detail, shared: template }), template);
  }
  return template;
}
