import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import yaml from 'js-yaml';
import { buildingDoor } from '../src/editor/world/settlements/SettlementBuildingCatalog.js';
import { drainJob } from '../src/editor/world/settlements/SettlementArrayJobs.js';
import { interiorCellJob } from '../src/editor/world/settlements/view/interior/InteriorCellBake.js';
import { InteriorCellStreamer } from '../src/editor/world/settlements/view/interior/InteriorCellStreamer.js';
import { NEUTRAL_MOOD, roomMood } from '../src/editor/world/settlements/view/interior/RoomMood.js';
import { bakeRoomUpdate } from '../src/editor/world/settlements/view/interior/InteriorFrameBake.js';
import { lightPatch } from '../src/editor/world/settlements/view/interior/InteriorLightRanges.js';
import { createInteriorMeshes } from '../src/editor/world/settlements/view/interior/InteriorMeshes.js';

const load = name => yaml.load(readFileSync('config/' + name + '.yaml', 'utf8'));
const { moods } = load('interior-moods');
const { bounce } = load('qa/interior-bounce');
const tavern = { kind: 'tavern', x: 20, z: 12, yaw: 0.4, pad: 40, variant: 0, door: buildingDoor('granite-slate', 'tavern', 0) };

const building = { ...tavern, x: 38, yaw: Math.PI / 2 };
const mood = roomMood(moods, 'umbrakor', building.kind);

test('a nearby trace never queues the cell for bounced light', () => {
  let sent;
  const streamer = new InteriorCellStreamer(load('qa/interior-cells'), () => ({
    postMessage(data) { sent = data; }, terminate() {}
  }), { bounce, moods });
  streamer.refinement = { reset() {} };
  const site = { props: null, plan: { profile: { hasRegionalIdentity: true } } };
  streamer.start(site, { buildings: [tavern, building] }, null, 0);
  assert.equal(sent.lighting, null);
  assert.equal(sent.refine, true);
  assert.deepEqual(streamer.lightingOf(site, [building]).moods, [roomMood(moods, null, 'tavern')]);
  streamer.reset();
});

test('one rotated room matches a full trace, leaves its neighbour alone and restores every byte', () => {
  const cell = lighting => drainJob(interiorCellJob([tavern, building], null, 64, lighting, true));
  const base = cell(null);
  const meshes = createInteriorMeshes(base.groups, {}, new Map(), { live: true });
  const room = { meshes, lightRanges: base.lights[1] };
  const { groups, channels } = bakeRoomUpdate({ building, refine: true, lightOnly: true, lighting: { bounce, moods: [mood] } }, null);
  assert.deepEqual(groups, []);
  const snapshot = () => meshes.map(({ geometry }) => Object.fromEntries(
    Object.entries(geometry.attributes).map(([name, attr]) => [name, attr.array.slice()])));
  const before = snapshot();
  assert.throws(() => lightPatch(room, channels, true, 1));
  assert.throws(() => lightPatch(room, channels.slice(1), true, Infinity));
  assert.throws(() => lightPatch(room, [...channels, channels[0]], true, Infinity));
  assert.deepEqual(snapshot(), before);
  const patch = lightPatch(room, channels, true, 2097152);
  patch.apply(0.5);
  const half = snapshot();
  const flame = meshes.findIndex(mesh => mesh.userData.interiorKey === 'flame');
  assert.notDeepEqual(half[flame].color, before[flame].color);
  for (const { slot, start, count } of base.lights[0]) {
    for (const [name, attr] of Object.entries(meshes[slot].geometry.attributes)) {
      const part = data => data[slot][name].subarray(start * attr.itemSize, (start + count) * attr.itemSize);
      assert.deepEqual(part(half), part(before));
    }
  }
  patch.apply(1);
  const reference = cell({ bounce, moods: [{ ...NEUTRAL_MOOD, fill: 1, bounce: 0 }, mood] });
  for (const { slot } of room.lightRanges) {
    const { fire, sky, color } = meshes[slot].geometry.attributes;
    const target = reference.groups[slot];
    assert.deepEqual(fire.array, target.fire);
    assert.deepEqual(sky.array, target.sky instanceof Float32Array ? target.sky : new Uint8Array(target.sky.buffer, target.sky.byteOffset, target.sky.byteLength));
    assert.deepEqual(color.array, slot === flame ? target.colors : before[slot].color);
  }
  const all = snapshot();
  patch.setEmitters(1, 0);
  const hearth = snapshot();
  patch.setEmitters(0, 1);
  const candles = snapshot();
  assert.notDeepEqual(hearth[flame].color, candles[flame].color);
  patch.setEmitters(0, 0);
  const dark = snapshot();
  for (const { slot, start, count } of room.lightRanges) {
    const key = meshes[slot].userData.interiorKey;
    if (key === 'sparks' || key === 'ember') {
      assert.ok(dark[slot].hearthLevel.subarray(start, start + count).every(x => x === 0));
    }
    if (key === 'sparks') continue;
    const field = key === 'flame' ? 'color' : 'fire';
    for (let i = start * 3; i < (start + count) * 3; i++) {
      assert.ok(Math.abs(hearth[slot][field][i] + candles[slot][field][i] - all[slot][field][i]) < 1e-5);
      assert.equal(dark[slot][field][i], 0);
    }
    assert.deepEqual(dark[slot].sky, all[slot].sky);
  }
  patch.setEmitters(1, 1);
  assert.deepEqual(snapshot(), all);
  patch.apply(0.5);
  assert.deepEqual(snapshot(), half);
  patch.restore();
  assert.deepEqual(snapshot(), before);
});

test('a room made entirely of frame materials needs no shared lighting writes in detail mode', () => {
  const room = { meshes: [{ userData: { interiorKey: 'wood' } }], lightRanges: [{ slot: 0, start: 0, count: 3 }] };
  const patch = lightPatch(room, [], false, 256);
  assert.equal(patch.bytes, 0);
  assert.throws(() => lightPatch(room, [], true, 256));
  const attribute = { array: Float32Array.of(1, 2, 3), updateRanges: [], addUpdateRange() {} };
  patch.attach(attribute, Float32Array.of(1, 0, 1));
  patch.setEmitters(0, 1);
  assert.deepEqual([...attribute.array], [0, 2, 2]);
  patch.setEmitters(1, 1);
  assert.deepEqual([...attribute.array], [1, 2, 3]);
});
