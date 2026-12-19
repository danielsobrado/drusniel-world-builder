import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { formatWorldVisualRunStatus, formatWorldVisualStamp, worldVisualStamp } from '../src/editor/performance/qa/WorldVisualStamp.js';
import { stampShot } from '../scripts/lib/world-visual-stamp.mjs';

const editor = (mode) => {
  const camera = { position: { x: 10, y: 52, z: -4 }, rotation: { x: -0.2, y: 1.25 }, fov: 68 };
  return {
    viewModeController: { mode, camera, freeFly: { camera } },
    terrainView: { floatingOrigin: { toCanonical: (x, z) => ({ x: x + 1000, z: z - 500 }) }, getWorldHeight: () => 27 },
    playerController: { yaw: 0.5, pitch: -0.08 },
    dayNightCycle: { hour: 21.03, dayCount: 7.4 },
    weatherSettings: { weatherMode: 'snow', weatherIntensity: 1 },
  };
};

test('a stamp holds what goTo needs to return to the view', () => {
  const walk = worldVisualStamp(editor('player'), 'ilondar');
  assert.deepEqual(walk, { world: 'ilondar', mode: 'player', x: 1010, z: -504, yaw: 0.5, pitch: -0.08, fov: 68,
    hour: 21.05, day: 7.4, weather: 'snow', weatherIntensity: 1 });
  const fly = worldVisualStamp(editor('fly'));
  assert.equal(fly.heightAboveGround, 25);
  assert.deepEqual([fly.yaw, fly.pitch], [1.25, -0.2]);
  const [summary, call] = formatWorldVisualStamp(fly, 'src 61b6247c');
  assert.match(summary, /^src 61b6247c \| procedural fly x1010 z-504 \+25m/);
  assert.deepEqual(JSON.parse(call.slice('goTo('.length, -1)), fly);
});

test('a harness shot keeps its size and gets the stamp in its bottom-left corner', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'stamp-'));
  try {
    const png = path.join(dir, 's.png'), jpg = path.join(dir, 's.jpg');
    await sharp({ create: { width: 640, height: 360, channels: 3, background: '#40a040' } }).png().toFile(png);
    await stampShot(png, ['src x | a <b> & c', 'goTo({})'], jpg);
    assert.deepEqual(await sharp(png).metadata().then(m => [m.width, m.height]), [640, 360]);
    assert.deepEqual(await sharp(jpg).metadata().then(m => [m.width, m.height]), [960, 540]);
    const { data } = await sharp(png).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    const at = (x, y) => data[(y * 640 + x) * 3 + 1];
    assert.ok(at(600, 355) < 0x60 && at(600, 10) === 0xa0, 'darkened band at the bottom only');
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('the run status names the QA shot, its place in the run, its step and how long it has waited', () => {
  const since = 1_000_000;
  assert.equal(formatWorldVisualRunStatus({ id: 'stonehold-off-12', index: 24, total: 24, phase: 'loading world ilondar', since }, since + 312_400),
    'QA stonehold-off-12 · 24/24 · loading world ilondar · 312 s');
  assert.equal(formatWorldVisualRunStatus({ id: 'forest-off-12' }), 'QA forest-off-12');
  assert.equal(formatWorldVisualRunStatus(null), null);
  assert.equal(formatWorldVisualRunStatus({ phase: 'idle' }), null);
});
