import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import yaml from 'js-yaml';
import { float, vec4 } from 'three/tsl';
import { buildingDoor } from '../src/editor/world/settlements/SettlementBuildingCatalog.js';
import { drainJob } from '../src/editor/world/settlements/SettlementArrayJobs.js';
import { FIRE_MEAN, sourceFlicker } from '../src/editor/world/settlements/view/interior/FireMaterials.js';
import { InteriorBuilder } from '../src/editor/world/settlements/view/interior/InteriorBuilder.js';
import { interiorCellJob } from '../src/editor/world/settlements/view/interior/InteriorCellBake.js';
import { createInteriorMeshes } from '../src/editor/world/settlements/view/interior/InteriorMeshes.js';
import { lightPatch } from '../src/editor/world/settlements/view/interior/InteriorLightRanges.js';
import { validateResponse } from '../src/editor/world/settlements/view/interior/RoomReflection.js';
import { chandelierWicks, lightsOf, resolveEmitters } from '../src/editor/world/settlements/view/interior/RoomPlan.js';
import { share, SHARE_MAX } from '../src/editor/world/settlements/view/interior/FireTransfer.js';
import { buildShader, shaderTestRenderer } from './helpers/buildShader.js';
import { evaluateShaderNode } from './helpers/evaluateShaderNode.js';

const { response } = yaml.load(readFileSync('config/qa/interior-bounce.yaml', 'utf8'));
const building = { kind: 'tavern', variant: 0, x: 4, z: 8, yaw: 0.3, pad: 0, door: buildingDoor('granite-slate', 'tavern', 0) };
const source = x => ({ at: [x, 1, 0], color: [1, 0.72, 0.4], strength: 1, radius: 2 });
const read = (packed, t) => evaluateShaderNode(sourceFlicker(response.emitters,
  vec4(...Array.from(packed, v => v / 255)), float(t)));

function sample(lights, x) {
  const b = new InteriorBuilder();
  b.sourceMotion = true;
  b.enter(building, lights);
  b.use('plain').reserveVertices(1);
  b.vertex([x, 0, 0], [0, 1, 0], [1, 1, 1], 0, 0);
  return b.arrays()[0].firePhase;
}

test('direct light carries the phase of each source, blends by power and ignores source order', () => {
  const a = source(-1), b = source(1);
  const left = sample([a], -1), right = sample([b], 1);
  assert.deepEqual(sample([a], 1), left);
  assert.notDeepEqual(left, right);
  const both = sample([a, b], 0);
  assert.deepEqual(both, sample([b, a], 0));
  assert.equal(read(sample([], 0), 1), FIRE_MEAN);
  for (let i = 0; i < 80; i++) {
    const t = i / 30;
    assert.ok(Math.abs(read(both, t) - (read(left, t) + read(right, t)) / 2) < 0.001);
    assert.ok(Math.abs(read(left, t) - FIRE_MEAN) <= response.emitters.amplitude + 1e-8);
  }
  assert.throws(() => validateResponse({ ...response, emitters: { ...response.emitters, drift: NaN } }));
});

test('both hearth lobes agree and candle cards use the phase of their own wick', () => {
  const a = source(-1), b = source(1);
  assert.deepEqual(sample([{ ...a, hearth: true }], 0), sample([{ ...b, hearth: true }], 0));
  const builder = new InteriorBuilder();
  builder.sourceMotion = true;
  builder.enter(building, [a, b]);
  builder.use('flame').card([0.9, 1, 0], [1.1, 1, 0], [1.1, 1.1, 0], [0.9, 1.1, 0], [1, 1, 1]);
  assert.deepEqual([...builder.arrays()[0].firePhase], Array(4).fill([...sample([b], 1)]).flat());
});

test('packed hearth shares and motion survive partial dimming, darkness and restoration', () => {
  const patch = lightPatch({ meshes: [], lightRanges: [] }, [], false, Infinity);
  const attribute = array => ({ array, updateRanges: [], addUpdateRange() {} });
  const phase = attribute(Uint8Array.of(179, 84, 191, 131));
  const fire = attribute(Float32Array.of(2, 1, 0));
  const original = phase.array.slice();
  assert.equal(share(0, 0), 0);
  assert.equal(share(3, 3), SHARE_MAX);
  patch.attach(fire, Uint16Array.of(share(0.7, 2), share(0.25, 1), 0), phase);
  patch.setEmitters(1, 0);
  assert.ok(Math.abs(fire.array[0] - 0.7) <= 1 / SHARE_MAX);
  assert.deepEqual([...phase.array], [179, 84, 128, 128]);
  patch.setEmitters(0, 0.5);
  assert.deepEqual([...phase.array], [128, 128, 160, 130]);
  patch.setEmitters(0, 0);
  assert.equal(read(phase.array, 1), FIRE_MEAN);
  patch.setEmitters(1, 1);
  assert.deepEqual(phase.array, original);
  assert.deepEqual([...fire.array], [2, 1, 0]);
});

test('only live batches add motion and both shader backends stay within eight buffer slots', () => {
  const build = refine => drainJob(interiorCellJob([building], null, 64, null, refine)).groups;
  assert.ok(build(false).every(group => !group.firePhase));
  const meshes = createInteriorMeshes(build(true), {}, new Map(), { response, live: true });
  for (const mesh of meshes) {
    const { firePhase, position } = mesh.geometry.attributes;
    assert.ok(Object.keys(mesh.geometry.attributes).length <= 8, mesh.name);
    if (!firePhase) {
      assert.ok(['ember', 'sky', 'sparks'].includes(mesh.userData.interiorKey));
      continue;
    }
    assert.equal(firePhase.count, position.count);
    for (const forceWebGL of [true, false]) {
      const { vertexShader } = buildShader(mesh, shaderTestRenderer({ forceWebGL }));
      assert.match(vertexShader, /firePhase/);
    }
  }
});

test('a chandelier divides its energy among four distinct wick positions', () => {
  const piece = { type: 'chandelier', x: -0.5, z: 1.3 };
  const room = { doorLeft: -1, doorRight: 1, inner: 3, depth: 2 };
  const lights = lightsOf(room, [piece], 3).filter(light => !light.sky);
  assert.equal(lights.length, 1);
  const candles = resolveEmitters(lights);
  assert.equal(candles.length, 4);
  assert.deepEqual(candles.map(light => light.at), chandelierWicks(piece, 3));
  assert.equal(candles.reduce((sum, light) => sum + light.strength, 0), lights[0].strength);
  assert.equal(new Set(candles.map(light => sample([light], 0).join())).size, 4);
});
