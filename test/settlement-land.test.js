import assert from 'node:assert/strict';
import test from 'node:test';
import { SettlementLand } from '../src/editor/world/settlements/SettlementLand.js';
import { settlementProfile } from '../src/editor/world/settlements/SettlementProfile.js';

const TILE = 2;
const burg = (id, metresX, population = 0.4) => ({ id, name: `burg ${id}`, population, cellX: metresX / TILE, cellZ: 0 });
/** Lands a map whose ground is dry where `dry(metresX, metresZ)` says so. */
const land = (dry, step = 128, height = () => 5) => new SettlementLand({ tileSize: TILE, landSearchStepCells: step,
  sampleGround: (x, z) => height(x * TILE, z * TILE), isBuildable: (x, z) => dry(x * TILE, z * TILE) });
const metres = (a, b) => Math.hypot(a.cellX - b.cellX, a.cellZ - b.cellZ) * TILE;

test('a burg on dry land stays where the map puts it', () => {
  const at = burg(1, 0);
  assert.deepEqual(land(() => true).place([at]), [at]);
});

test('a burg kilometres out at sea comes to the nearest shore, and not beyond five kilometres', () => {
  const near = burg(1, 0), far = burg(2, -3000);
  const placed = land((x) => x > 3000).place([near, far]);
  assert.deepEqual(placed.map(({ id }) => id), [1]);
  assert.ok(placed[0].shifted);
  assert.ok(metres(placed[0], near) >= 3000 && metres(placed[0], near) < 3400, `moved ${metres(placed[0], near)} m`);
});

test('a rock too small for the town is passed over', () => {
  const town = burg(1, 0, 20), { radius } = settlementProfile(town);
  const rock = (x, z) => Math.hypot(x - 2048, z) < 60;
  const [placed] = land((x, z) => rock(x, z) || x < -3000).place([town]);
  assert.ok(placed.cellX * TILE < -3000 + radius, 'it goes on to the mainland');
});

test('a mountainside is passed over for the level ground beyond it', () => {
  const [placed] = land((x) => x > 2000, 128, (x) => Math.max(0, 3000 - x)).place([burg(1, 0)]);
  assert.ok(placed.cellX * TILE > 2900, `stands at ${placed.cellX * TILE} m`);
});

test('a hillside is taken where there is no gentle ground within reach', () => {
  const [placed] = land((x) => x > 2000, 128, (x) => x * 0.3).place([burg(1, 0)]);
  assert.ok(placed.cellX * TILE > 2000 && placed.cellX * TILE < 2600, `stands at ${placed.cellX * TILE} m`);
});

test('a burg on a valley wall moves to the ground beside it, and stays put where there is none', () => {
  const wall = (x) => Math.max(0, Math.min(200, x + 100)), at = burg(1, 0);
  const [moved] = land(() => true, 128, wall).place([at]);
  assert.ok(moved.shifted && metres(moved, at) <= 144, `moved ${metres(moved, at)} m`);
  assert.deepEqual(land(() => true, 128, (x) => x).place([at]), [at]);
});

test('a burg brought from afar keeps off other towns, whichever comes first in the map', () => {
  const lost = burg(1, 0), home = burg(2, 2100);
  const placed = land((x) => x > 2000).place([lost, home]);
  assert.deepEqual(placed.map(({ id }) => id), [1, 2], 'the order of the map is kept');
  assert.equal(placed[1], home, 'the town that has its ground keeps it');
  const apart = settlementProfile(lost).reach + settlementProfile(home).reach;
  assert.ok(metres(...placed) >= apart, `${metres(...placed)} m of ${apart}`);
});

test('two burgs brought to one shore do not share their ground', () => {
  const placed = land((x) => x > 2000).place([burg(1, 0), burg(2, 10)]);
  assert.equal(placed.length, 2);
  assert.ok(metres(...placed) >= placed.reduce((sum, town) => sum + settlementProfile(town).reach, 0));
});

test('a map without an atlas looks no farther than the ground round the burg', () => {
  assert.deepEqual(land((x) => x > 2000, 0).place([burg(1, 0)]), []);
});
