import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { expandReleaseMatrix, nightGatesFor } from '../scripts/lib/look-release-matrix.mjs';

const fixture = JSON.parse(readFileSync(new URL('../scripts/fixtures/environment-look-shots.json', import.meta.url), 'utf8'));

test('the release matrix covers every configured biome at every hour, gating only clear noon', () => {
  const matrix = { hours: [7, 12], gateHour: 12, weather: { wet: ['rain'] }, biomes: [{ pose: 'a' }, { pose: 'b', weather: 'wet' }] };
  const shots = expandReleaseMatrix(matrix, [{ pose: 'a', weather: 'off', hour: 12 }]);
  assert.deepEqual(shots.map((s) => `${s.pose}-${s.weather}-${s.hour}${s.gate === false ? '' : '*'}`),
    ['a-off-7', 'b-off-7', 'b-off-12*', 'b-rain-7', 'b-rain-12']);

  const poses = new Map(fixture.poses.map((pose) => [pose.id, pose]));
  const tiles = new Set(fixture.matrix.biomes.map(({ pose }) => poses.get(pose)?.tileId));
  for (const id of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 32]) assert.ok(tiles.has(id), `biome ${id} is in the matrix`);
  for (const { pose, weather } of fixture.matrix.biomes) {
    // The runner derives `<id>-air` from every canopy pose.
    assert.ok(poses.has(pose) || poses.get(pose.replace(/-air$/, ''))?.canopy, `matrix pose ${pose} exists`);
    if (weather) assert.ok(fixture.matrix.weather[weather], `weather class ${weather} exists`);
  }
  for (const pose of fixture.poses.filter((p) => p.find)) assert.equal(pose.find, 'biome');
});

test('night shots take the night floor; day shots keep the default', () => {
  const night = { fromHour: 20, 'full.meanMin': 15 };
  assert.deepEqual(nightGatesFor(night, { hour: 21 }), { 'full.meanMin': 15 });
  assert.deepEqual(nightGatesFor(night, { hour: 18.6 }), {});
  assert.deepEqual(nightGatesFor(undefined, { hour: 21 }), {});
  assert.ok(fixture.nightGates['full.meanMin'] < fixture.gates['full.meanMin']);
});
