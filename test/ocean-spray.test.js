import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveOceanSpray, oceanSprayEnabled } from '../src/editor/water/OceanSprayConfig.js';
import { sprayTicks, sprayProbes, sprayCrestIntensity, oceanSprayParticle } from '../src/editor/water/OceanSprayMath.js';

const settings = resolveOceanSpray({ enabled: true });

test('spray configuration is opt-in and tier-limited', () => {
  assert.equal(oceanSprayEnabled(resolveOceanSpray(), 'ultra'), false);
  assert.equal(oceanSprayEnabled(settings, 'medium'), false);
  assert.equal(oceanSprayEnabled(settings, 'high'), true);
  for (const bad of [null, { updateHz: 3.5 }, { highMaxMist: 300, highMaxDroplets: 10 },
    { minimumStorm: 1 }, { maxEventsPerStep: 9 }, { typo: true }]) assert.throws(() => resolveOceanSpray(bad));
});

test('fixed steps reset on seeks and bound catch-up', () => {
  assert.deepEqual(sprayTicks(null, 10, settings), { reset: true, ticks: [] });
  assert.deepEqual(sprayTicks(10, 10.01, settings).ticks, []);
  assert.deepEqual(sprayTicks(10, 10.2, settings).ticks, [101, 102]);
  assert.deepEqual(sprayTicks(10, 10.4, settings).ticks, [103, 104]);
  assert.equal(sprayTicks(10, 9, settings).reset, true);
  assert.equal(sprayTicks(10, 11, settings).reset, true);
});

test('canonical probes are deterministic, unique and radius bounded at planet scale', () => {
  for (const [x, z] of [[0, 0], [-4_226_432.25, 278_528.5]]) {
    const points = sprayProbes(x, z, 42, settings);
    assert.deepEqual(points, sprayProbes(x, z, 42, settings));
    assert.ok(points.length > 0 && points.length <= settings.probesPerStep);
    assert.equal(new Set(points.map(p => `${p.gx}:${p.gz}`)).size, points.length);
    assert.ok(points.every(p => Math.hypot(p.x - x, p.z - z) <= settings.radiusMeters));
  }
});

test('only storm crests emit; particle trajectories and lifetimes are deterministic', () => {
  assert.equal(sprayCrestIntensity(0.7, 0.8, 0.7, 0.2, settings), 0);
  assert.equal(sprayCrestIntensity(0.7, 0.8, 0.9, 1, settings), 0);
  assert.ok(sprayCrestIntensity(0.7, 0.9, 0.8, 1, settings) > 0);
  const event = { x: 10, z: 20, y: 1, gx: 1, gz: 3, tick: 200, time: 20,
    windDirection: 0, windSpeed: 24, intensity: 1 };
  const drop = oceanSprayParticle(event, 0, false, settings);
  const mist = oceanSprayParticle(event, 1, true, settings);
  assert.deepEqual(drop, oceanSprayParticle(event, 0, false, settings));
  assert.ok(drop.vx > 0 && drop.life > 0 && mist.vx > 0);
  assert.ok(mist.gravity < drop.gravity && mist.life > drop.life && mist.opacity < drop.opacity);
});
