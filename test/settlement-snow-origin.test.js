import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three/webgpu';
import { positionGeometry, positionWorld } from 'three/tsl';
import { createPavingMaterial } from '../src/editor/world/settlements/paving/SettlementPavingMaterial.js';
import { placeSettlementSnow, snowSettlementMaterial } from '../src/editor/world/settlements/view/SettlementSnow.js';
import { acquireWorldNoise } from '../src/editor/stylized/worldNoise.js';
import { evaluateShaderNode as evaluate } from './helpers/evaluateShaderNode.js';

const TOWN = { x: -152960, z: -69248 }, SPOT = [40.25, 12.5, 47.2];
/** Origins a player can arrive with: whole chunks apart, and one far out. */
const ORIGINS = [{ x: 0, z: 0 }, { x: -151936, z: -68096 }, { x: -164736, z: -68992 }];

/** Where a material reads the shared noise at SPOT of the town, for those of its reads that follow a position. */
function noiseReads(material, origin) {
  placeSettlementSnow(origin);
  const values = new Map([
    [positionGeometry, SPOT],
    [positionWorld, [TOWN.x + SPOT[0] - origin.x, SPOT[1], TOWN.z + SPOT[2] - origin.z]],
  ]);
  const reads = new Set();
  for (const root of [material.colorNode, material.opacityNode, material.roughnessNode, material.emissiveNode]) {
    root?.traverse((node) => {
      if (!node.isTextureNode || node.value !== acquireWorldNoise().texture) return;
      let placed = false;
      node.uvNode.traverse((part) => { placed ||= values.has(part); });
      if (placed) reads.add(node.uvNode);
    });
  }
  return [...reads].map((uv) => evaluate(uv, { values }));
}

const apart = (a, b) => { const d = Math.abs(a - b) % 1; return Math.min(d, 1 - d); };

function sameFromEveryOrigin(material, least) {
  const [first, ...others] = ORIGINS.map((origin) => noiseReads(material, origin));
  assert.ok(first.length >= least, `only ${first.length} noises follow a position`);
  for (const reads of others) {
    reads.forEach((uv, i) => uv.forEach((v, axis) => assert.ok(apart(v, first[i][axis]) < 1e-6, `noise ${i} moved by ${apart(v, first[i][axis])} of its tile`)));
  }
}

test('a street is trodden, frayed and snowed alike from wherever the player came', () => {
  const set = { name: 'probe', color: new THREE.Texture(), normal: new THREE.Texture(), arm: new THREE.Texture() };
  for (const layer of ['earth', 'cobble', 'flagstone']) sameFromEveryOrigin(createPavingMaterial(layer, set, 'granite', 1), 3);
});

test('snow on houses and bridges keeps its edge from wherever the player came', () => {
  const material = new THREE.MeshStandardNodeMaterial();
  snowSettlementMaterial(material, 'roof');
  sameFromEveryOrigin(material, 2);
});
