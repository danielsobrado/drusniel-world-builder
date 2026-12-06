import assert from 'node:assert/strict';
import test from 'node:test';
import { DRY_BENT_SPACING_METERS, dryBridgeRecord, findDryRouteBridges } from '../src/editor/stylized/path/dryBridgeField.js';
import { buildPathBridgesGeometry } from '../src/editor/stylized/path/pathBridgeGeometry.js';

// A V-shaped ravine 20 m deep across x = 0..60, banks at 10 m.
const ravine = (x) => 10 - 20 * (1 - Math.abs(x - 30) / 30);

test('a dry span becomes a straight deck with trestle bents standing on the ravine floor', () => {
  const bridge = dryBridgeRecord({
    startX: 0, startZ: 5, endX: 60, endZ: 5, deckA: 10, deckB: 12, halfWidth: 3, groundAt: ravine,
  });
  assert.equal(bridge.length, 60);
  assert.equal(bridge.archRise, 0);
  assert.equal(bridge.piers.length, Math.round(60 / DRY_BENT_SPACING_METERS) - 1);
  for (const pier of bridge.piers) {
    const x = pier.t * 60;
    assert.ok(Math.abs(pier.bedY - ravine(x)) < 1e-9, 'each bent stands on the ground under it');
    assert.ok(10 + 2 * pier.t - pier.bedY > 0.6);
  }
  assert.equal(bridge.bedY, Math.min(...bridge.piers.map((pier) => pier.bedY)));
  assert.ok(Number.isNaN(bridge.waterSurface));
  const geometry = buildPathBridgesGeometry([bridge]);
  geometry.computeBoundingBox();
  assert.ok(geometry.boundingBox.min.y < bridge.bedY, 'bents reach the ravine floor');
  assert.ok(geometry.boundingBox.max.y > 12, 'railings stand above the deck');
});

test('routes near a cell yield their marked spans as world-space bridges', () => {
  const tileSize = 2;
  const route = { halfWidth: 3 };
  const trails = {
    nearbyRoutesInBounds: () => [{ route, distance: 0, along: 40 }],
    bridgeSpansNear: () => [{ startAlong: 20, endAlong: 80, deckStart: 10, deckEnd: 12 }],
    pointAt: (_route, along) => ({ x: along / tileSize, z: -5 / tileSize }),
  };
  const sampler = { tileSize, sampleHeight: (x) => ravine(x - 20) };
  const [bridge] = findDryRouteBridges(0, 0, 32, 32, sampler, trails, 256);
  assert.equal(bridge.startX, 20);
  assert.equal(bridge.endX, 80);
  assert.equal(bridge.startZ, 5);
  assert.equal(bridge.deckB, 12);
  assert.equal(findDryRouteBridges(0, 0, 32, 32, sampler, {}, 256).length, 0);
});
