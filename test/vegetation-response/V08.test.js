import assert from 'node:assert/strict';
import test from 'node:test';

import { DEFAULT_VEGETATION_RESPONSE_SETTINGS } from '../../src/editor/stylized/forest/vegetationResponseSettings.js';
import { configureVegetationResponse, vegetationResponseSelectorFromLocation, vegetationResponseState } from '../../src/editor/stylized/forest/vegetationResponse.js';
import { CardVisibilityReach, eligibleCardReductions, quantizedCardReach, visibleCardReach } from '../../src/editor/stylized/meadow/cardVisibilityReach.js';
import { createCardVisibility } from '../../src/editor/stylized/meadow/cardVisibility.js';

const arm = mode => configureVegetationResponse(undefined, { selector: vegetationResponseSelectorFromLocation({ search: `?qaVisual=1&vegetationResponse=${mode}` }, true), log: { info() {} } });
const cards = DEFAULT_VEGETATION_RESPONSE_SETTINGS.cards;
const run = (controller, seconds, signals, dt = 0.1) => {
  let factor = controller.factor;
  for (let t = 0; t < seconds - 1e-9; t += dt) factor = controller.update(dt, signals);
  return factor;
};

test('canopy alone, or any missing signal, never reduces reach', () => {
  assert.deepEqual(eligibleCardReductions({ canopy: 1 }, cards), []);
  assert.deepEqual(eligibleCardReductions({ canopy: 1, outerBandOccluded: null }, cards), []);
  assert.deepEqual(eligibleCardReductions({ fogTransmittance: Number.NaN }, cards), []);
  assert.deepEqual(eligibleCardReductions({}, cards), []);
  const controller = new CardVisibilityReach(() => cards);
  assert.equal(run(controller, 10, { canopy: 1 }), 1);
});

test('the minimum eligible factor wins, after enterSeconds, moving over transitionSeconds', () => {
  const controller = new CardVisibilityReach(() => cards);
  const signals = { canopy: 0.9, outerBandOccluded: true, fogTransmittance: 0.01 };
  assert.equal(run(controller, cards.enterSeconds - 0.2, signals), 1, 'waits for continuous eligibility');
  run(controller, 0.3, signals);
  assert.equal(controller.target, Math.min(cards.forest, cards.fog));
  assert.equal(controller.reason, 'fog');
  assert.ok(controller.factor > controller.target, 'moves gradually');
  run(controller, cards.transitionSeconds + 0.2, signals);
  assert.equal(controller.factor, cards.fog);
});

test('release waits restoreSeconds; a cut, open portal or fast turn restores at once', () => {
  const controller = new CardVisibilityReach(() => cards);
  run(controller, cards.enterSeconds + cards.transitionSeconds + 0.5, { noExteriorSightline: true });
  assert.equal(controller.factor, cards.enclosed);
  controller.update(cards.restoreSeconds / 2, {});
  assert.equal(controller.target, cards.enclosed, 'brief loss of proof keeps the target');
  assert.equal(controller.update(0.01, { noExteriorSightline: true, restoreNow: true }), 1);
  assert.equal(controller.stats.immediateRestores, 1);
  assert.equal(run(controller, cards.enterSeconds - 0.2, { noExteriorSightline: true }), 1, 'restarts the entry wait');
});

test('membership is quantized to tiles and never below the overlap plus one tile', () => {
  const base = 240, fadeIn = 36, tileSize = 32;
  assert.deepEqual(quantizedCardReach({ base, factor: 1, fadeIn, tileSize }), { distance: 240, membership: 240 });
  const reduced = quantizedCardReach({ base, factor: 0.65, fadeIn, tileSize });
  assert.equal(reduced.distance, 156);
  assert.equal(reduced.membership, 160);
  assert.ok(reduced.membership >= reduced.distance);
  const tiny = quantizedCardReach({ base, factor: 0.01, fadeIn, tileSize });
  assert.equal(tiny.distance, fadeIn + tileSize);
  const a = quantizedCardReach({ base, factor: 0.66, fadeIn, tileSize }), b = quantizedCardReach({ base, factor: 0.665, fadeIn, tileSize });
  assert.notEqual(a.distance, b.distance);
  assert.equal(a.membership, b.membership, 'a small step changes the fade, not the layout');
});

test('with nothing proven hidden, V08 keeps the regional limit exactly and never adds a ring of faded tiles', () => {
  const base = 240, fadeIn = 60, tileSize = 32;
  for (const regionalFactor of [1, 0.9, 0.7, 0.55, 0.01]) {
    const regional = Math.min(base, Math.max(fadeIn + tileSize, base * regionalFactor));
    assert.deepEqual(visibleCardReach({ base, regionalFactor, visibilityFactor: 1, fadeIn, tileSize }),
      { distance: regional, membership: regional });
    for (const visibilityFactor of [0.9, 0.65, 0.5]) {
      const reach = visibleCardReach({ base, regionalFactor, visibilityFactor, fadeIn, tileSize });
      assert.ok(reach.membership <= regional && reach.distance <= reach.membership, `${regionalFactor}/${visibilityFactor}`);
    }
  }
  assert.deepEqual(visibleCardReach({ base, regionalFactor: 0.9, visibilityFactor: 0.65, fadeIn, tileSize }), { distance: 156, membership: 160 });
});

test('off: no adapter; V08: adapter with registered signal sources, missing data keeps full reach', () => {
  arm('off');
  assert.equal(createCardVisibility(), null);
  assert.deepEqual(vegetationResponseState().consumers, {});
  arm('V08');
  const visibility = createCardVisibility();
  const camera = { position: { x: 0, y: 2, z: 0 }, matrixWorld: { elements: new Array(16).fill(0).map((_, i) => (i % 5 === 0 ? 1 : 0)) } };
  for (let t = 0; t < 4000; t += 100) assert.equal(visibility.update(t, camera), 1);
  visibility.addSignalSource(() => ({ fogTransmittance: 0 }));
  let factor = 1;
  for (let t = 4000; t < 8000; t += 100) factor = visibility.update(t, camera);
  assert.equal(factor, cards.fog);
  camera.position.x = 500;
  assert.equal(visibility.update(8100, camera), 1, 'a teleport restores at once');
  assert.deepEqual(vegetationResponseState().consumers.V08, ['meadowCards']);
  arm('off');
});

test('negative control: V07 alone builds no adapter', () => {
  arm('V07');
  assert.equal(createCardVisibility(), null);
  arm('off');
});
