import * as THREE from 'three/webgpu';
import { createLabMesh } from '../../../../labs/labMesh.js';
import { stones } from '../../../../labs/stones.js';
import { STONE_PALETTES } from '../../../workshop/ProceduralWorkshopMaterials.js';
import { projectedUvAt } from '../../../workshop/WorkshopProjectedUv.js';
import { SETTLEMENT_STONES, stoneSeed } from '../SettlementStones.js';

/** Moss, as a linear vertex-colour multiplier over the neutral stone surface. */
const MOSS = Object.freeze([0.2, 0.3, 0.12]);
/** Texture repeats per unit of the (unit-sized) stone: a loose stone shows a patch, not a tile. */
const UV_DENSITY = 0.9;

/** Metres across a rock pack is brought to, as the geometric mean of its two sides: the unit a stone's size scales. */
const PACK_FOOTPRINT = 1.1;
/** Of a pack's levels, the one for buildings past the near tier. */
const PACK_FAR_LEVEL = 1;

/**
 * Shapes by kind and variant. They are the same in every town and small (23, about 0.3 MB together), so each is made
 * once and kept for as long as the thread lives.
 */
const shapes = new Map();

function withUvs(shape, density) {
  const { positions, normals, tones } = shape, uvs = new Float32Array(tones.length * 2);
  for (let vertex = 0; vertex < tones.length; vertex += 1) {
    const offset = vertex * 3;
    projectedUvAt(uvs, vertex * 2, positions[offset], positions[offset + 1], positions[offset + 2],
      normals[offset], normals[offset + 1], normals[offset + 2], density);
  }
  return { ...shape, uvs };
}

function shapeOf(kind, variant) {
  const id = `${kind}:${variant}`;
  let shape = shapes.get(id);
  if (!shape) {
    const { archetype, uvDensity = UV_DENSITY } = SETTLEMENT_STONES[kind];
    const [{ parts: [{ attributes, index }] }] = stones.generate(stones.normalize({ archetype, seed: stoneSeed(kind, variant) }));
    const [positions, normals, tones, cavities, mosses] = ['position', 'normal', 'tone', 'cavity', 'moss'].map((name) => attributes[name].array);
    shape = withUvs({ positions, normals, tones, cavities, mosses, index }, uvDensity);
    shapes.set(id, shape);
  }
  return shape;
}

/** The stone's tone, cavity and moss as vertex colour in one palette, as the workshop's masonry carries it. */
function stoneColors({ tones, cavities, mosses }, palette) {
  const linearBase = new THREE.Color().setRGB(...palette.base.map(v => v / 255), THREE.SRGBColorSpace).toArray();
  const colors = new Float32Array(tones.length * 3);
  for (let vertex = 0; vertex < tones.length; vertex += 1) {
    const offset = vertex * 3;
    // Tone runs light on worn faces; cavities sit in their own shadow.
    // Kept a shade under the dressed masonry: field stone is weathered, not cut.
    const shade = (0.46 + tones[vertex] * 0.42) * (1 - cavities[vertex] * 1.6);
    const moss = Math.min(1, mosses[vertex] * 0.9);
    for (let channel = 0; channel < 3; channel += 1) {
      // The palette is sRGB. A loose stone stands among the scattered boulders, not in
      // a wall, so it takes the natural rock's linear albedo (granite ~0.25): read as
      // linear the byte drew field stones near-white beside them (2026-11-27 QA).
      const stone = linearBase[channel] * shade;
      colors[offset + channel] = Math.max(0, stone + (MOSS[channel] - stone) * moss);
    }
  }
  return colors;
}

function partOf(shape, style) {
  const attribute = (array, itemSize) => ({ array, itemSize, normalized: false });
  // Copies: a transferred buffer would be gone for the next town's palette.
  return {
    slot: 'stone',
    attributes: {
      position: attribute(shape.positions.slice(), 3),
      normal: attribute(shape.normals.slice(), 3),
      color: attribute(stoneColors(shape, STONE_PALETTES[style] ?? STONE_PALETTES.granite), 3),
      uv: attribute(shape.uvs.slice(), 2),
    },
    index: shape.index.slice(),
  };
}

const buffersOf = (parts) => parts.flatMap(({ attributes, index }) => [...Object.values(attributes).map(({ array }) => array.buffer), index.buffer]);

/**
 * One pooled loose stone as mesh data, in the form of SettlementMeshData. Runs in the settlement worker; where there is
 * none, the pool fetches this module and runs it on the main thread. It is kept out of what the main thread imports at
 * startup, because the stone library comes with it.
 *
 * @param {{ style: string }} style the town's style, for its stone palette
 * @param {string} kind
 * @param {number} variant
 */
export function buildStoneMeshData({ style }, kind, variant) {
  const near = [partOf(shapeOf(kind, variant), style)];
  // A few hundred triangles at most: one tier serves every distance.
  return { data: { archetype: 'loose-stone', near, far: null, houseLod: null }, transfer: buffersOf(near) };
}

/** Which rock of the Stone Lab stands for a kind in a town of this stone, or null where the kind has none. */
export function rockPackOf({ style }, kind) {
  const { packs } = SETTLEMENT_STONES[kind];
  return packs ? packs[style] ?? packs.granite : null;
}

/**
 * One pooled large rock as mesh data, near and far, from a rock pack. Baked, which takes a lab thread; without threads
 * the enlarged stone of `buildStoneMeshData` stands there.
 */
export async function buildRockMeshData({ style }, kind, variant, preset) {
  // Fetched by the first town with such a rock: the packer is large, and most towns have none.
  const { bakeRock } = await import('../../../../labs/rockPacks.js');
  const levels = await bakeRock({ preset, seed: stoneSeed(kind, variant) });
  const { min, max } = createLabMesh('near', [{ slot: 'stone', attributes: { position: { array: levels[0].positions, itemSize: 3 } }, index: levels[0].index }]).bounds;
  const scale = PACK_FOOTPRINT / Math.sqrt((max[0] - min[0]) * (max[2] - min[2]));
  const [near, far] = [levels[0], levels[Math.min(PACK_FAR_LEVEL, levels.length - 1)]].map((level) =>
    [partOf(withUvs({ ...level, positions: level.positions.map((value) => value * scale) }, UV_DENSITY), style)]);
  return { data: { archetype: 'rock-pack', near, far, houseLod: null }, transfer: buffersOf([...near, ...far]) };
}
