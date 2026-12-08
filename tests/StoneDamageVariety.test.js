import assert from 'node:assert/strict';
import test from 'node:test';
import { constructionStoneEdgeWearProfile } from '../src/editor/construction/config/ConstructionStoneEdgeWearProfiles.generated.js';
import { constructionStoneReliefProfile } from '../src/editor/construction/config/ConstructionStoneReliefProfiles.generated.js';
import { resolveStoneTopology } from '../src/editor/construction/compile/ConstructionStoneTopologyResolver.js';
import { sampleStoneEdgeWear } from '../src/editor/construction/masonry/StoneEdgeWearField.js';
import { sampleStoneFaceRelief } from '../src/editor/construction/masonry/StoneFaceReliefField.js';
import { createBeveledQuadProfile } from '../src/editor/workshop/ProceduralWorkshopGeometry.js';
import { CONSTRUCTION_MORTAR_CONFIG } from '../src/editor/construction/render/ConstructionMortarConfig.js';

const wear = constructionStoneEdgeWearProfile('soft-limestone-rubble');
const relief = constructionStoneReliefProfile('soft-limestone-rubble');
const WIDTH = 0.64;
const HEIGHT = 0.34;
const DEPTH = 0.8;
const recess = CONSTRUCTION_MORTAR_CONFIG.faceRecess;

function wearFor(stableIndex, { side = 'front', category = 'field', profile = wear } = {}) {
  return sampleStoneEdgeWear({
    profile, seed: 3141, stableIndex, category, side,
    width: WIDTH, height: HEIGHT, depth: DEPTH, mortarFaceRecess: recess,
  });
}

function countKinds(options) {
  const counts = { intact: 0, chipped: 0, spalled: 0, broken: 0 };
  for (let index = 0; index < 4000; index += 1) counts[wearFor(index, options).damage] += 1;
  return counts;
}

test('a wall mixes intact, chipped, spalled and broken stones at the configured rates', () => {
  const counts = countKinds();
  for (const kind of ['broken', 'chipped', 'spalled']) {
    const rate = counts[kind] / 4000;
    assert.ok(Math.abs(rate - wear.damage[kind].chance) < 0.025, `${kind} rate ${rate}`);
  }
  assert.ok(counts.intact > 2500);
});

test('dressed stones are damaged less often than field stones', () => {
  const field = countKinds();
  const ashlar = countKinds({ category: 'ashlar' });
  assert.ok(ashlar.intact > field.intact);
});

test('a profile without damage leaves every stone intact', () => {
  const profile = { ...wear, damage: undefined };
  assert.equal(countKinds({ profile }).intact, 4000);
});

function topologyFor(stableIndex) {
  const corners = [
    [-WIDTH / 2, -HEIGHT / 2], [WIDTH / 2, -HEIGHT / 2],
    [WIDTH / 2, HEIGHT / 2], [-WIDTH / 2, HEIGHT / 2],
  ];
  const { radius } = createBeveledQuadProfile({ corners, depth: DEPTH, bevelRatio: 0.09 });
  const faceRelief = (side) => sampleStoneFaceRelief({
    profile: relief, seed: 3141, stableIndex, category: 'field', side,
    width: WIDTH, height: HEIGHT, bevelRadius: radius, mortarFaceRecess: recess,
  });
  return resolveStoneTopology({
    stoneShape: {
      corners, width: WIDTH, height: HEIGHT, depth: DEPTH, bevelRatio: 0.09,
      detail: 2, position: [0, 0, 0], rotation: [0, 0, 0],
    },
    faceRelief: { enabled: true, front: faceRelief('front'), back: faceRelief('back') },
    edgeWear: { enabled: true, front: wearFor(stableIndex), back: wearFor(stableIndex, { side: 'back' }) },
    mortarConfig: CONSTRUCTION_MORTAR_CONFIG,
  });
}

/** Largest inward pull of any outer-loop point from the source rectangle. */
function deepestCut(loop) {
  return Math.max(...loop.map(([x, y]) => Math.min(WIDTH / 2 - Math.abs(x), HEIGHT / 2 - Math.abs(y))));
}

test('damaged stones resolve, stay inside their cell and cut deeper than worn ones', () => {
  const firstOf = (kind) => {
    for (let index = 0; index < 4000; index += 1) if (wearFor(index).damage === kind) return index;
    throw new Error(`no ${kind} stone`);
  };
  const intactCut = deepestCut(topologyFor(firstOf('intact')).front.sourceLoop);
  for (const kind of ['chipped', 'spalled', 'broken']) {
    const topology = topologyFor(firstOf(kind));
    assert.equal(topology.valid, true, kind);
    for (const [x, y] of topology.front.sourceLoop) {
      assert.ok(Math.abs(x) <= WIDTH / 2 + 1e-9 && Math.abs(y) <= HEIGHT / 2 + 1e-9, `${kind} left its cell`);
    }
    assert.ok(deepestCut(topology.front.sourceLoop) > intactCut, `${kind} is no deeper than wear`);
  }
});
