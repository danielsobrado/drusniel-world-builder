// P10 tests (docs/plans/visual-realism/09-effects-2026-12-20.md and the P8–P12 vectors of
// 12-examples-2026-12-20.md).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import yaml from 'js-yaml';
import { validateVisualEffectProfiles } from '../../src/editor/vfx/ambient/visualEffectProfiles.js';
import { AnchorEmission, particleState, requestsInTick, vortexOffset } from '../../src/editor/vfx/ambient/ambientEmission.js';
import {
  admitRequests, coverageLimitPixels, rankVirtualLights, sortTranslucent, uploadRows, virtualLightFalloff,
} from '../../src/editor/vfx/ambient/ambientBudget.js';
import { AmbientAnchorAdapter } from '../../src/editor/vfx/ambient/AmbientAnchorAdapter.js';

const profiles = validateVisualEffectProfiles(yaml.load(readFileSync(new URL('../../config/visual-effect-profiles.yaml', import.meta.url), 'utf8')));
const near = (a, b, e = 1e-12) => assert.ok(Math.abs(a - b) <= e, `${a} ≈ ${b}`);

test('profiles: sixteen rows with known styles; invalid rows fail at load', () => {
  assert.equal(Object.keys(profiles.rows).length, 16);
  assert.equal(profiles.styles.ember.blend, 'additive');
  assert.throws(() => validateVisualEffectProfiles({ ...yaml.load(readFileSync(new URL('../../config/visual-effect-profiles.yaml', import.meta.url), 'utf8')),
    rows: { bad: { rate: 0, life: 1, size: [0.1, 0.1], vy: 0, spread: 0, g: 0, wind: 0, reach: 1, style: 'smoke' } } }), /rows\.bad\.rate/);
});

test('telescoping 30 Hz demand: 120 at rate 12, 8 at rate .8, over 300 ticks', () => {
  const total = (rate, phase) => Array.from({ length: 300 }, (_, k) => requestsInTick(k, rate, phase)).reduce((a, b) => a + b, 0);
  assert.equal(total(12, 0.25), 120);
  assert.equal(total(0.8, 0.25), 8);
  assert.equal(total(12, 0.25), Math.floor(120.25) - Math.floor(0.25));
});

function ordinals(frameHz, seconds, row = profiles.rows.forgeSpark) {
  const e = new AnchorEmission({ ownerId: 'forge-1', row, phase: 0.37, startTick: 0 });
  const out = [];
  for (let f = 1; f <= frameHz * seconds; f += 1) out.push(...e.advance(f / frameHz).map(s => `${s.tick}:${s.ordinal}`));
  return { out, skipped: e.skippedTicks };
}

test('30, 60 and 120 Hz frames give the same spawn ordinals over 10 s', () => {
  const a = ordinals(30, 10);
  assert.deepEqual(ordinals(60, 10).out, a.out);
  assert.deepEqual(ordinals(120, 10).out, a.out);
  assert.equal(a.skipped, 0);
  assert.equal(a.out.length, 120);
});

test('a 12-tick frame processes four ticks and reports eight skipped; ordinals stay aligned', () => {
  const e = new AnchorEmission({ ownerId: 'o', row: profiles.rows.forgeSpark, phase: 0.1, startTick: 0 });
  const first = e.advance(12 / 30);
  assert.equal(e.skippedTicks, 8);
  assert.equal(e.nextTick, 12);
  assert.ok(first.every(s => s.tick >= 8 && s.tick <= 11), 'only the last four ticks are processed');
  const reference = new AnchorEmission({ ownerId: 'o', row: profiles.rows.forgeSpark, phase: 0.1, startTick: 0 });
  const all = [];
  for (let k = 1; k <= 12; k += 1) all.push(...reference.advance(k / 30));
  assert.deepEqual(first.map(s => s.ordinal), all.filter(s => s.tick >= 8).map(s => s.ordinal));
});

test('pause holds, teleport and room entry never repay a backlog, transients stop on time', () => {
  const emitted = [];
  const adapter = new AmbientAnchorAdapter({ profiles, worldSeed: 3, emitVisualEvent: e => emitted.push(e) });
  const token = {};
  adapter.upsert({ ownerId: 'hearth-1', token, cell: '0,0', revision: 1, role: 'hearth', position: [0, 0, 0] }, 0);
  for (let f = 1; f <= 30; f += 1) adapter.update(f / 30);
  const afterOne = emitted.length;
  assert.equal(afterOne, 5, 'rate 5 over one second');
  adapter.update(1);
  assert.equal(emitted.length, afterOne, 'paused: simulation time held');
  adapter.unloadCell('0,0');
  adapter.update(30);
  adapter.upsert({ ownerId: 'hearth-1', token, cell: '0,0', revision: 1, role: 'hearth', position: [0, 0, 0] }, 30);
  adapter.update(30.2);
  assert.ok(emitted.length - afterOne <= 2, 'no 29 s backlog after reload');
  const candle = new AnchorEmission({ ownerId: 'c', row: profiles.rows.candle, phase: 0, startTick: 0 });
  candle.advance(5);
  assert.ok(candle.finished);
  assert.equal(candle.ordinal, 3, '6 per second for .5 s');
});

test('motion: closed-form path, firefly wobble zero at birth, leaf spin, fades', () => {
  const row = profiles.rows.forgeSpark;
  const s = particleState({ p0: [0, 0, 0], row, U0: 0, U1: 1, windAtBirth: [0, 0, 0], age: 0.5, distanceM: 1 });
  near(s.position[0], 1.5 * 0.5);
  near(s.position[1], 2.2 * 0.5 - 0.5 * 6 * 0.25);
  const fly = particleState({ p0: [1, 2, 3], row: profiles.rows.firefly, U0: 0.3, U1: 0, windAtBirth: [0, 0, 0], age: 0, distanceM: 1 });
  assert.deepEqual(fly.position, [1, 2, 3]);
  const leaf = particleState({ p0: [0, 0, 0], row: profiles.rows.fallingLeaf, U0: 0, U1: 0, windAtBirth: [0, 0, 0], age: 1, distanceM: 1 });
  near(leaf.angle, 2);
  assert.equal(particleState({ p0: [0, 0, 0], row, U0: 0, U1: 0, windAtBirth: [0, 0, 0], age: 0.3, distanceM: 30 }).alphaFactor, 0, 'past reach');
  assert.equal(particleState({ p0: [0, 0, 0], row, U0: 0, U1: 0, windAtBirth: [0, 0, 0], age: 0, distanceM: 1 }).alphaFactor, 0, 'fades in');
  const bubble = particleState({ p0: [0, 5, 0], row: profiles.rows.bubble, U0: 0, U1: 0, windAtBirth: [0, 0, 0], age: 0.3, distanceM: 1, waterHeight: () => 1.25 });
  assert.equal(bubble.position[1], 1.25);
  near(Math.hypot(vortexOffset(0, 0, 2)[0], vortexOffset(0, 0, 2)[2]), 0.3);
});

test('budget: coverage vector, upload rows, gameplay reserved, sub-pixel rejected, stable order', () => {
  assert.equal(coverageLimitPixels(2560, 1440, profiles.coverageFraction.desktop), 294912);
  assert.equal(Math.floor(294912 / (32 * 32)), 288);
  assert.equal(uploadRows(512, 2048), 256);
  const requests = [
    { id: 'spell', gameplay: true, peakAlpha: 1, diameterPixels: 100, ageSeconds: 0, boundsPixels: 1e9 },
    ...Array.from({ length: 300 }, (_, i) => ({ id: `fx${String(i).padStart(3, '0')}`, peakAlpha: 0.2, diameterPixels: 32, ageSeconds: 0, boundsPixels: 1024 })),
    { id: 'dot', peakAlpha: 1, diameterPixels: 0.4, ageSeconds: 0, boundsPixels: 1 },
  ];
  const { admitted, counters } = admitRequests(requests, {
    capacity: 1e5, gameplayInUse: 0, fxSlots: 1024, targetPixels: 2560 * 1440, coverageFraction: 0.08, minDiameterPixels: 0.5,
  });
  assert.ok(admitted.some(r => r.id === 'spell'), 'gameplay is never rejected');
  assert.equal(counters.rejected.subpixel, 1);
  assert.equal(admitted.length - 1, 288);
  assert.equal(counters.rejected.coverage, 12);
  const tight = admitRequests(requests, { capacity: 10, gameplayInUse: 5, fxSlots: 1024, targetPixels: 1e9, coverageFraction: 1, minDiameterPixels: 0.5 });
  assert.equal(tight.admitted.length, 1 + 4, 'cosmetic slots are min(free capacity, fxSlots)');
  assert.deepEqual(tight.admitted.slice(1).map(r => r.id), ['fx000', 'fx001', 'fx002', 'fx003']);
});

test('virtual lights: gameplay first, one cosmetic winner, bounded falloff, no scene lights', () => {
  const ranked = rankVirtualLights([
    { id: 'b', tint: [1, 0.5, 0.1], intensity: 4, distance: 2 },
    { id: 'a', tint: [1, 0.5, 0.1], intensity: 4, distance: 2 },
    { id: 'g', gameplay: true, tint: [1, 1, 1], intensity: 1, distance: 9 },
  ]);
  assert.equal(ranked.gameplay.length, 1);
  assert.equal(ranked.cosmetic.id, 'a', 'ties by id');
  assert.equal(virtualLightFalloff(3), 0);
  assert.equal(virtualLightFalloff(0), 1);
  assert.equal(virtualLightFalloff(1, 3, 0), 0, 'room visibility isolates');
  const sources = readFileSync(new URL('../../src/editor/vfx/ambient/AmbientAnchorAdapter.js', import.meta.url), 'utf8');
  assert.doesNotMatch(sources, /PointLight|SpotLight|new THREE/);
  const order = sortTranslucent([{ depth: 1, ownerId: 'a', ordinal: 2 }, { depth: 1, ownerId: 'a', ordinal: 1 }, { depth: 5, ownerId: 'z', ordinal: 0 }]);
  assert.deepEqual(order.map(p => p.depth * 10 + p.ordinal), [50, 11, 12]);
});
