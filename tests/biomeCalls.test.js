import assert from 'node:assert/strict';
import test from 'node:test';
import { existsSync, readFileSync } from 'node:fs';
import { load } from 'js-yaml';

import { resolveBiomeLooks } from '../src/editor/biomes/BiomeLooks.js';
import { BIOME_CALLS, BIOME_CALL_TAKES, BiomeCalls, CallCast, biomeCallWeights } from '../src/editor/audio/biome_calls.js';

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

test('the animals about change with time, and every one gets its turn', () => {
  const row = Object.freeze(['a', 'b', 'c', 'd']);
  let seed = 7;
  const cast = new CallCast({ random: () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; } });
  const first = cast.pick(row);
  assert.equal(new Set(first).size, 2);
  cast.advance(5);
  assert.deepEqual(cast.pick(row), first, 'they stay a while');
  const heard = new Set(first);
  for (let minute = 0; minute < 40; minute += 1) {
    cast.advance(60);
    const about = cast.pick(row);
    assert.equal(new Set(about).size, 2, 'never the same animal twice');
    about.forEach((call) => heard.add(call));
  }
  assert.deepEqual([...heard].sort(), [...row]);
  const pair = Object.freeze(['a', 'b']);
  assert.equal(cast.pick(pair), pair);
  const weights = biomeCallWeights({ tiles: [1, 1], callsByTile: { day: { 1: row }, night: {} }, night: false, hush: 0, pick: cast.pick });
  assert.deepEqual(Object.keys(weights).sort(), [...cast.pick(row)].sort());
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
