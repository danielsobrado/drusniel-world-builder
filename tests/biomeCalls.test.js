import assert from 'node:assert/strict';
import test from 'node:test';
import { existsSync, readFileSync } from 'node:fs';
import { load } from 'js-yaml';

import { resolveBiomeLooks } from '../src/editor/biomes/BiomeLooks.js';
import { BIOME_CALLS, BIOME_CALL_TAKES, BiomeCalls, biomeCallWeights } from '../src/editor/audio/biome_calls.js';

const looks = resolveBiomeLooks(load(readFileSync(new URL('../config/biome-looks.yaml', import.meta.url), 'utf8')).biomeLooks);

test('every biome row has day and night calls, and every call has its takes', () => {
  for (const id of Object.keys(looks.names)) {
    assert.ok(looks.calls.day[id]?.length && looks.calls.night[id]?.length, `Biome ${id} lacks day or night calls`);
  }
  for (const call of Object.keys(BIOME_CALLS)) {
    for (let take = 1; take <= BIOME_CALL_TAKES; take++) {
      const file = `${call}-${String(take).padStart(2, '0')}.mp3`;
      assert.ok(existsSync(new URL(`../public/audio/biome-calls/${file}`, import.meta.url)), `${file} is missing`);
    }
  }
});

test('calls follow the biome, the hour and the weather', () => {
  const tiles = [6, 6, 6, 4];
  const day = biomeCallWeights({ tiles, callsByTile: looks.calls, night: false, hush: 0 });
  assert.ok(day.woodpecker > 0.9 && day.skylark > 0 && day.skylark < day.woodpecker);
  assert.equal(day['tawny-owl'], undefined, 'no owls by day');
  const night = biomeCallWeights({ tiles, callsByTile: looks.calls, night: true, hush: 0 });
  assert.ok(night['tawny-owl'] > 0.9 && night.nightjar > 0);
  assert.equal(night.woodpecker, undefined);
  const rain = biomeCallWeights({ tiles, callsByTile: looks.calls, night: false, hush: 1 });
  assert.ok(Math.abs(rain.woodpecker - day.woodpecker * 0.2) < 1e-9);
  assert.deepEqual(biomeCallWeights({ tiles, callsByTile: looks.calls, night: false, hush: 0, underwater: true }), {});
});

test('nothing loads until a call is first heard', () => {
  const fetched = [];
  const ctx = {
    createBufferSource: () => ({ connect() {}, start() {}, stop() {} }),
    createGain: () => ({ gain: { value: 0 }, connect() {} }),
    decodeAudioData: async () => ({ duration: 2, numberOfChannels: 1, length: 1 }),
  };
  const calls = new BiomeCalls({ getContext: () => ctx, getDestination: () => ({}), random: () => 0.5 });
  calls.bank.fetchBytes = async (url) => { fetched.push(url); return new ArrayBuffer(8); };
  const listener = { x: 0, z: 0, y: 0, yaw: 0 };
  calls.update({}, 0.4, listener, {}, true);
  assert.deepEqual(fetched, []);
  calls.update({ heron: 1 }, 0.4, listener, {}, true);
  assert.deepEqual(fetched.sort(), Array.from({ length: BIOME_CALL_TAKES }, (_, i) => `/audio/biome-calls/heron-${String(i + 1).padStart(2, '0')}.mp3`));
  calls.dispose();
});
