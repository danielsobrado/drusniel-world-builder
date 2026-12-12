import assert from 'node:assert/strict';
import test from 'node:test';
import { oceanStormEnabled, resolveOceanStorm } from '../src/editor/water/OceanStormConfig.js';

test('storm appearance is opt-in and limited to high and ultra', () => {
  assert.equal(oceanStormEnabled(resolveOceanStorm(), 'ultra'), false);
  const settings = resolveOceanStorm({ enabled: true });
  for (const tier of ['low', 'medium', undefined]) assert.equal(oceanStormEnabled(settings, tier), false);
  for (const tier of ['high', 'ultra']) assert.equal(oceanStormEnabled(settings, tier), true);
});

test('storm appearance rejects invalid and unbounded settings', () => {
  for (const input of [null, [], { enabled: 1 }, { shadowStrength: 1.1 },
    { shadowNearMeters: 18, shadowFarMeters: 6 }, { foamDecaySeconds: 0 },
    { faceDetailDistanceMeters: Infinity }, { foamHistorySeconds: NaN }]) {
    assert.throws(() => resolveOceanStorm(input));
  }
});

test('storm appearance merges overrides without mutating defaults', () => {
  const settings = resolveOceanStorm({ foamHistorySeconds: 2 });
  assert.equal(settings.foamHistorySeconds, 2);
  assert.equal(resolveOceanStorm().foamHistorySeconds, 1.2);
});
