import assert from 'node:assert/strict';
import test from 'node:test';
import { townSnow } from '../src/editor/world/settlements/view/SettlementClimate.js';

test('a town whose own tiles are all street holds the snow of the land beneath them', () => {
  const [street, tundra] = [20, 10];
  const snowGroundByTile = []; snowGroundByTile[tundra] = 0.8;
  const generator = { sampleTile: () => street, sampleBiome: () => tundra };
  assert.ok(Math.abs(townSnow(generator, { cellX: 0, cellZ: 0 }, snowGroundByTile) - 0.8) < 1e-9);
});
