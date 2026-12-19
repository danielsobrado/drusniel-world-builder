import assert from 'node:assert/strict';
import test from 'node:test';
import { existsSync, readFileSync } from 'node:fs';
import { load } from 'js-yaml';

import { resolveBiomeLooks } from '../src/editor/biomes/BiomeLooks.js';
import { FOOTSTEP_GROUNDS, classifyFootstepGround } from '../src/editor/audio/footstep_surface.js';
import { FOOTSTEP_GAITS, FootstepLoops, gaitWeights } from '../src/editor/audio/footstep_loops.js';
import { settle } from '../test/helpers/async.js';

const looks = resolveBiomeLooks(load(readFileSync(new URL('../config/biome-looks.yaml', import.meta.url), 'utf8')).biomeLooks);
const loopFile = (ground, gait) => new URL(`../public/audio/footstep-loops/${ground}-${gait}.mp3`, import.meta.url);

test('every biome row names a ground, and every ground has a walk and a run loop', () => {
  for (const id of Object.keys(looks.names)) {
    assert.ok(looks.footsteps[id], `Biome ${id} (${looks.names[id]}) lacks \`footsteps\` in config/biome-looks.yaml`);
  }
  for (const ground of Object.keys(FOOTSTEP_GROUNDS)) {
    for (const gait of FOOTSTEP_GAITS) assert.ok(existsSync(loopFile(ground, gait)), `${ground}-${gait}.mp3 is missing`);
  }
});

test('a footfall takes its ground from the biome row, under snow, water and beach', () => {
  const at = (tileId, extra = {}) => classifyFootstepGround({
    inWater: false, heightAboveSea: 40, snow: 0, tileId, groundByTile: looks.footsteps, ...extra,
  });
  for (const tileId of [3, 9, 11]) assert.equal(at(tileId), looks.footsteps[tileId], `tile ${tileId} takes its shipped ground`);
  assert.equal(at(11, { snow: 1 }), 'ice', 'glacier ice stays ice under its snow');
  assert.equal(at(9, { snow: 0.7 }), 'snow');
  assert.equal(at(4, { heightAboveSea: 1 }), 'sand');
  assert.equal(at(12, { heightAboveSea: 1 }), 'mud', 'a bog at sea level is still a bog');
  assert.equal(at(4, { inWater: true }), 'water');
  assert.equal(at(200), 'grass', 'an unlisted tile walks on grass');
});

test('speed mixes idle, walk and run', () => {
  assert.deepEqual(gaitWeights(0, 9, 16.2), { walk: 0, run: 0 });
  assert.deepEqual(gaitWeights(9, 9, 16.2), { walk: 1, run: 0 });
  assert.deepEqual(gaitWeights(16.2, 9, 16.2), { walk: 0, run: 1 });
  const between = gaitWeights(12.6, 9, 16.2);
  assert.ok(Math.abs(between.walk - 0.5) < 1e-9 && Math.abs(between.run - 0.5) < 1e-9);
});

function fakeBus() {
  const fetched = [];
  const gain = () => ({ gain: { value: 0 }, connect() {} });
  const ctx = {
    createBufferSource: () => ({ connect() {}, start() {}, stop() {} }),
    createGain: gain,
    decodeAudioData: async () => ({ duration: 3, numberOfChannels: 1, length: 1 }),
  };
  const audioBus = { synthManager: { ctx, master: {}, isEnabled: () => true } };
  return { audioBus, fetched, fetchBytes: async (url) => { fetched.push(url); return new ArrayBuffer(8); } };
}

test('loops load on the first step onto a ground and crossfade to the next', async () => {
  const { audioBus, fetched, fetchBytes } = fakeBus();
  const loops = new FootstepLoops({ audioBus, walkSpeed: 9, runSpeed: 16.2 });
  loops.bank.fetchBytes = fetchBytes;
  assert.equal(fetched.length, 0, 'nothing loads at startup');
  loops.setGround('sand');
  let t = 0;
  const walk = () => { t += 0.1; loops.update(t, { x: t * 9, z: 0, grounded: true }); };
  for (let i = 0; i < 10; i += 1) walk();
  assert.deepEqual(fetched, ['/audio/footstep-loops/sand-walk.mp3']);
  await settle();
  for (let i = 0; i < 10; i += 1) walk();
  assert.ok(loops.covers('sand'));
  const sand = loops.beds.get('sand.walk').gain.gain;
  assert.ok(sand.value > 0.4, 'the walk loop is up to its level');

  loops.setGround('snow');
  walk();
  walk();
  assert.ok(sand.value > 0.05 && sand.value < 0.55, 'the old ground fades rather than cuts');
  for (let i = 0; i < 20; i += 1) loops.update(t += 0.1, { x: 90, z: 0, grounded: true });
  assert.ok(sand.value < 0.01, 'standing still silences the loops');
  loops.dispose();
});
