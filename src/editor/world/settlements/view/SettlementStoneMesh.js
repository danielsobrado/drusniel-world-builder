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
 * One pooled loose stone as a part the instanced renderers can draw.
 *
 * The stone library returns renderer-neutral arrays — shape plus per-vertex
 * tone, cavity and moss. Here they become vertex colour in the town's own stone
 * palette, exactly as the workshop's masonry carries it, over the same neutral
 * stone surface set: a boulder by the wall is the wall's stone.
 *
 * @param {{ kind: string, variant: number, style: { style: string }, surfaces?: { stone?: object } }} entry
 * @returns {Array<{ geometry: THREE.BufferGeometry, material: THREE.Material, matrix: THREE.Matrix4 }>}
 */
export function createSettlementStoneParts(entry) {
  const { archetype, uvDensity = UV_DENSITY } = SETTLEMENT_STONES[entry.kind];
  const [{ parts: [{ attributes, index }] }] = stones.generate(stones.normalize({ archetype, seed: stoneSeed(entry.kind, entry.variant) }));
  const [positions, normals, tones, cavities, mosses] = ['position', 'normal', 'tone', 'cavity', 'moss'].map((name) => attributes[name].array);
  const palette = STONE_PALETTES[entry.style.style] ?? STONE_PALETTES.granite;
  const linearBase = new THREE.Color().setRGB(...palette.base.map(v => v / 255), THREE.SRGBColorSpace).toArray();
  const count = positions.length / 3;
  const colors = new Float32Array(count * 3);
  const uvs = new Float32Array(count * 2);
  for (let vertex = 0; vertex < count; vertex += 1) {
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
    projectedUvAt(uvs, vertex * 2, positions[offset], positions[offset + 1], positions[offset + 2],
      normals[offset], normals[offset + 1], normals[offset + 2], uvDensity);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(positions), 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(normals), 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geometry.setIndex(new THREE.BufferAttribute(new Uint32Array(index), 1));
  const set = entry.surfaces?.stone ?? null;
  const material = new THREE.MeshStandardNodeMaterial({
    color: '#ffffff',
    map: set?.color ?? null,
    normalMap: set?.normal ?? null,
    roughnessMap: set?.arm ?? null,
    vertexColors: true,
    roughness: set ? 1 : 0.92,
    metalness: 0,
    envMapIntensity: 0.6,
  });
  material.userData.workshopSlot = 'stone';
  return [{ geometry, material, matrix: new THREE.Matrix4() }];
}
