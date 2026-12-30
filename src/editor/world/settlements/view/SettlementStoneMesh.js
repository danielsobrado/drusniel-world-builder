import * as THREE from 'three/webgpu';
import { stones } from '../../../../labs/stones.js';
import { STONE_PALETTES } from '../../../workshop/ProceduralWorkshopMaterials.js';
import { projectedUvAt } from '../../../workshop/WorkshopProjectedUv.js';
import { SETTLEMENT_STONES, stoneSeed } from '../SettlementStones.js';

/** Moss, as a linear vertex-colour multiplier over the neutral stone surface. */
const MOSS = Object.freeze([0.2, 0.3, 0.12]);
/** Texture repeats per unit of the (unit-sized) stone: a loose stone shows a patch, not a tile. */
const UV_DENSITY = 0.9;

/**
 * Shapes by kind and variant. They are the same in every town and small (23, about 0.3 MB together), so each is made
 * once and kept for as long as the thread lives.
 */
const shapes = new Map();

function shapeOf(kind, variant) {
  const id = `${kind}:${variant}`;
  let shape = shapes.get(id);
  if (!shape) {
    const { archetype, uvDensity = UV_DENSITY } = SETTLEMENT_STONES[kind];
    const [{ parts: [{ attributes, index }] }] = stones.generate(stones.normalize({ archetype, seed: stoneSeed(kind, variant) }));
    const [positions, normals, tones, cavities, mosses] = ['position', 'normal', 'tone', 'cavity', 'moss'].map((name) => attributes[name].array);
    const uvs = new Float32Array(tones.length * 2);
    for (let vertex = 0; vertex < tones.length; vertex += 1) {
      const offset = vertex * 3;
      projectedUvAt(uvs, vertex * 2, positions[offset], positions[offset + 1], positions[offset + 2],
        normals[offset], normals[offset + 1], normals[offset + 2], uvDensity);
    }
    shape = { positions, normals, tones, cavities, mosses, uvs, index };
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
  const shape = shapeOf(kind, variant);
  const attribute = (array, itemSize) => ({ array, itemSize, normalized: false });
  // Copies: a transferred buffer would be gone for the next town's palette.
  const attributes = {
    position: attribute(shape.positions.slice(), 3),
    normal: attribute(shape.normals.slice(), 3),
    color: attribute(stoneColors(shape, STONE_PALETTES[style] ?? STONE_PALETTES.granite), 3),
    uv: attribute(shape.uvs.slice(), 2),
  };
  const index = shape.index.slice();
  return {
    // A few hundred triangles at most: one tier serves every distance.
    data: { archetype: 'loose-stone', near: [{ slot: 'stone', attributes, index }], far: null, houseLod: null },
    transfer: [...Object.values(attributes).map(({ array }) => array.buffer), index.buffer],
  };
}
