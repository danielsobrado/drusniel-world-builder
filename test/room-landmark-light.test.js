import test from 'node:test';
import assert from 'node:assert/strict';
import { bakeTransport, ROW } from '../src/editor/world/settlements/view/interior/RoomTransportBake.js';
import { readFileSync } from 'node:fs';
import yaml from 'js-yaml';
import { buildingDoor } from '../src/editor/world/settlements/SettlementBuildingCatalog.js';
import { bakeRoomUpdate } from '../src/editor/world/settlements/view/interior/InteriorFrameBake.js';
import { interiorContext, interiorFinish } from '../src/editor/world/settlements/view/interior/InteriorFinish.js';
import { frameGroupBytes } from '../src/editor/world/settlements/view/interior/InteriorTransfer.js';
import { NEUTRAL_MOOD } from '../src/editor/world/settlements/view/interior/RoomMood.js';
import { RoomBounce } from '../src/editor/world/settlements/view/interior/RoomBounce.js';
import { bakeRoomProbes } from '../src/editor/world/settlements/view/interior/RoomProbeBake.js';
import { markLightLayers, writeLightRun } from '../src/editor/world/settlements/view/interior/RoomLightPacking.js';
import { lightPatch } from '../src/editor/world/settlements/view/interior/InteriorLightRanges.js';

const landmark = { maxVertices: 8, secondaryRays: 8, secondaryPatch: 0.36, secondaryGain: 0.65, probeGrid: [2, 2, 2] };

function trace(profile) {
  const positions = [], normals = [], reflectance = [], indices = [];
  for (const h of [0, 2]) {
    const i = positions.length / 3;
    positions.push(-50, h, -50, 50, h, -50, 50, h, 50, -50, h, 50);
    for (let j = 0; j < 4; j++) {
      normals.push(0, h === 0 ? 1 : -1, 0);
      reflectance.push(0.8, 0.3, 0.1);
    }
    indices.push(i, i + 1, i + 2, i, i + 2, i + 3);
  }
  return new RoomBounce({ positions, normals, reflectance, indices }, () => [1, 1, 1, 1, 0, 0],
    { patch: 0.2, rays: 8, landmark: profile });
}

test('landmark returns coloured sky, a second diffuse bounce and bounded probes', () => {
  const room = trace(landmark);
  const sample = room.at([0, 1, 0], [0, 1, 0]);
  const single = trace({ ...landmark, secondaryGain: 0 }).at([0, 1, 0], [0, 1, 0]);
  assert.ok(sample[9] > single[9] && sample[9] > sample[10] && sample[10] > sample[11]);
  assert.ok(sample.every(Number.isFinite));
  assert.equal(trace({ ...landmark, maxVertices: 7 }).channels, 6);
  const probes = bakeRoomProbes(room, { x0: -1, x1: 1, back: -1, inner: 1 }, { floor: 0, height: 2 });
  assert.equal(probes.length, 32);
  assert.ok(probes.every(Number.isFinite));
  assert.ok(probes[0] > probes[2]);
});

test('a staged fade leaves shared attributes untouched and preserves the yaw byte on CPU fallback', () => {
  const attr = array => ({ array, itemSize: array.length, updateRanges: [], addUpdateRange() {} });
  const fire = attr(new Float32Array([1, 2, 3])), sky = attr(new Uint8Array([0, 10, 20, 99]));
  const room = { meshes: [{ geometry: { attributes: { fire, sky } }, userData: { interiorKey: 'plain' } }],
    lightRanges: [{ slot: 0, start: 0, count: 1 }] };
  const channels = [{ materialKey: 'plain', fire: new Float32Array([3, 4, 5]), sky: new Uint8Array([100, 110, 120, 99]) }];
  for (const staged of [true, false]) {
    const atlas = { weight: { value: 0 }, stage: () => staged };
    const patch = lightPatch(room, channels, false, 256, atlas);
    patch.apply(0.5);
    assert.equal(atlas.weight.value, 0.5);
    assert.equal(fire.array[0], staged ? 1 : 2);
    assert.equal(sky.array[0], staged ? 0 : 50);
    assert.equal(sky.array[3], 99);
    patch.restore();
    assert.deepEqual([...sky.array], [0, 10, 20, 99]);
    assert.deepEqual([...fire.array], [1, 2, 3]);
  }
});

test('layer publication rounds up and discards stale requests on a smaller revisit', () => {
  const layers = new Set();
  const texture = { addLayerUpdate: i => layers.add(i), clearLayerUpdates: () => layers.clear() };
  assert.equal(markLightLayers(texture, 4097, 4096), 131072);
  assert.deepEqual([...layers], [0, 1]);
  assert.equal(markLightLayers(texture, 4096, 4096), 65536);
  assert.deepEqual([...layers], [0]);
});

test('source fractions and direction bytes survive the float atlas at the largest exact packed value', () => {
  const data = new Float32Array(12);
  writeLightRun(data, 1, [1, 2, 3], [255, 255, 255, 41], [65535, 0, 32768], [255, 128, 1, 255]);
  assert.deepEqual([...data.slice(4)], [1, 2, 3, 16777215, 16777215, 128, 8388609, -1]);
});

test('changing emitters keeps a staged fade on the GPU', () => {
  const attr = array => ({ array, itemSize: array.length });
  const fire = attr(new Float32Array([1, 2, 3])), sky = attr(new Uint8Array([0, 10, 20, 99]));
  const room = { meshes: [{ geometry: { attributes: { fire, sky } }, userData: { interiorKey: 'plain' } }],
    lightRanges: [{ slot: 0, start: 0, count: 1 }] };
  const channels = [{ materialKey: 'plain', fire: new Float32Array([3, 4, 5]), hearth: new Uint16Array([65535, 0, 123]),
    sky: new Uint8Array([100, 110, 120, 99]) }];
  const atlas = { weight: { value: 0 }, stage: () => true, setEmitters(h, c) { this.levels = [h, c]; } };
  const patch = lightPatch(room, channels, false, 256, atlas);
  patch.apply(0.65);
  patch.setEmitters(0, 1);
  assert.deepEqual(atlas.levels, [0, 1]);
  assert.equal(atlas.weight.value, 0.65);
  assert.deepEqual([...fire.array], [1, 2, 3]);
  patch.restore();
  assert.equal(atlas.weight.value, 0);
});

test('a probe buried on one side records only valid hemisphere energy', () => {
  const bounce = { landmark: { probeGrid: [1, 1, 1] }, gather(p, n) {
    this.confidence = n[1] > 0 ? 1 : 0;
    return Array(12).fill(n[1] > 0 ? 2 : 100);
  } };
  const probes = bakeRoomProbes(bounce, { x0: -1, x1: 1, back: -1, inner: 1 }, { floor: 0, height: 2 });
  assert.deepEqual([...probes], [1, 1, 1, 0.5]);
});

test('room field stores visible faces and ambient response in floor-relative coordinates', () => {
  const room = trace(null);
  const data = bakeTransport(room, { x0: -2, x1: 2, back: -2, inner: 2 }, { floor: 0, height: 2 }, [4, 2, 4]);
  assert.equal(data.byteLength, 10240);
  assert.ok(data.every(Number.isFinite));
  for (let i = 0; i < data.length; i += ROW * 4) {
    assert.ok(data[i] > data[i + 1] && data[i + 1] > data[i + 2]);
    assert.ok(data[i + 3] > 0);
    assert.equal(data[i + 7], 1);
    assert.equal(data[i + 8 + 8], 0);
    const ceiling = i + 8 + 2 * 12;
    const ground = ceiling + 12;
    assert.equal(data[ceiling + 1], 2);
    assert.equal(data[ceiling + 5], -1);
    assert.equal(data[ground + 1], 0);
    assert.equal(data[ground + 5], 1);
    assert.ok(Math.abs(data[ground + 8] - 0.8) < 1e-6);
  }
});

test('buried probes carry no transport and split hearth coefficients stay independent', () => {
  const room = trace(null);
  room.splitFire = true;
  room.gather = (_, n) => {
    room.confidence = n[1] > 0 ? 1 : 0;
    return [1, 1, 1, 0, 0, 1, 0.5, 0.25, 0];
  };
  const bake = () => bakeTransport(room, { x0: -1, x1: 1, back: -1, inner: 1 }, { floor: 0.5, height: 1 }, [2, 2, 2]);
  const data = bake();
  assert.deepEqual([...data.slice(0, 8)], [0.5, 0.5, 0.5, 0.5, 0.25, 0.125, 0, 0.5]);
  assert.equal(data[8 + 2 * 12 + 1], 1.5);
  room.gather = () => { room.confidence = 0; return Array(9).fill(1); };
  assert.ok(bake().every(v => v === 0));
});

test('every landmark kind and the densest shop receive their light within the room budget', () => {
  const load = name => yaml.load(readFileSync('config/' + name + '.yaml', 'utf8'));
  const { landmarks, transport, updateBytes } = load('interior-lighting');
  const { bounce } = load('qa/interior-bounce');
  const settings = { ...load('interior-construction'), timber: load('qa/marlne-joinery').timber };
  const context = interiorContext({ settlement: { id: 8, cellX: 0, cellZ: 0 }, plan: {}, tileSize: 2 });
  for (const kind of [...landmarks.kinds, 'shop']) {
    const building = { kind, variant: 0, door: buildingDoor('granite-slate', kind, 0), x: 8, z: -16, yaw: 0.3, pad: 10 };
    const special = landmarks.kinds.includes(kind);
    const { groups, channels } = bakeRoomUpdate({ building, refine: true, lightOnly: false, limits: settings.finish,
      recipe: interiorFinish(building, context, settings),
      lighting: { bounce: { ...bounce, highlights: true, transportGrid: transport.grid, ...(special ? { landmark: landmarks } : {}) }, moods: [NEUTRAL_MOOD] } }, null);
    const light = channels.flatMap(channel => Object.values(channel)).filter(ArrayBuffer.isView)
      .reduce((sum, field) => sum + field.byteLength, 0);
    const bytes = groups.reduce((sum, group) => sum + frameGroupBytes(group), light);
    assert.equal(groups.every(group => group.skyTint), special, kind);
    assert.ok(bytes <= updateBytes, `${kind}: ${bytes}`);
  }
});
