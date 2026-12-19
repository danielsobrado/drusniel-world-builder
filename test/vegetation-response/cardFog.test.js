import test from 'node:test';
import assert from 'node:assert/strict';
import { FogExp2, PerspectiveCamera, OrthographicCamera, Vector2 } from 'three/webgpu';
import { configureVegetationResponse } from '../../src/editor/stylized/forest/vegetationResponse.js';
import { createCardVisibility } from '../../src/editor/stylized/meadow/cardVisibility.js';
import { cardFogTransmittance, skyCardFogSource } from '../../src/editor/stylized/meadow/cardFogVisibility.js';
import { CardVisibilityReach, eligibleCardReductions } from '../../src/editor/stylized/meadow/cardVisibilityReach.js';
import { DEFAULT_VEGETATION_RESPONSE_SETTINGS } from '../../src/editor/stylized/forest/vegetationResponseSettings.js';
import { MeadowGrassField } from '../../src/editor/stylized/meadow/MeadowGrassField.js';

const settings = DEFAULT_VEGETATION_RESPONSE_SETTINGS.cards;

test('visibility requires every corner of the projection, including shifted lenses', () => {
  const camera = new PerspectiveCamera(90, 1, 0.1, 1000);
  const atRange = () => cardFogTransmittance(camera, 0.03, 100);
  assert.ok(Math.abs(atRange() - Math.exp(-3)) < 1e-8);
  assert.ok(Math.exp(-9) < 0.02 && atRange() > 0.02);
  camera.setViewOffset(2000, 1000, 0, 0, 1000, 1000);
  assert.ok(atRange() > Math.exp(-3));
  assert.equal(cardFogTransmittance(new OrthographicCamera(), 2, 200), 1);
  assert.equal(cardFogTransmittance(camera, Number.NaN, 200), 1);
  assert.equal(cardFogTransmittance(camera, -2, 100), 1);
  camera.projectionMatrix.elements[4] = 0.2;
  assert.equal(atRange(), 1);
});

test('only sustained proof from one source earns a reduction', () => {
  const reach = new CardVisibilityReach(() => settings);
  assert.deepEqual(eligibleCardReductions({ fogTransmittance: -1, canopy: 2, outerBandOccluded: true }, settings), []);
  reach.update(0.7, { fogTransmittance: 0 });
  assert.equal(reach.update(0.7, { noExteriorSightline: true }), 1);
});

test('the live source protects the fade start and restores on sky, portal or material changes', t => {
  configureVegetationResponse({ enabled: true, features: { V08: true } });
  t.after(() => configureVegetationResponse());
  const camera = new PerspectiveCamera(90, 1, 0.1, 1000);
  const fog = new FogExp2(0, 0.024);
  const scene = { fog, fogNode: {} };
  const haze = { node: scene.fogNode, skyFog: fog, density: { value: fog.density }, aerialScale: { value: 1 } };
  const budget = { active: false };
  const field = Object.assign(Object.create(MeadowGrassField.prototype), {
    cards: { tileSize: 32, layoutState: new Float64Array(5), reach: 240 }, cardMaterial: { fog: true },
    baseCardDistance: 240, baseFarFade: new Vector2(210, 240), cardDistance: 240,
    uniforms: { cardFadeIn: { value: new Vector2(32, 36) }, farFade: { value: new Vector2(210, 240) },
      cardWidth: { value: 1 }, cardHeight: { value: 1 } },
  });
  const visibility = createCardVisibility();
  const view = { meadowGrass: field, cardVisibility: visibility, skyView: { sunHazeFog: haze }, terrainView: { scene, interiorCells: { budget } } };
  visibility.addSignalSource(skyCardFogSource(view, fog));
  visibility.addSignalSource(() => ({ restoreNow: false }));
  let time = 0;
  const tick = () => field.setVisibleCardReach(1, visibility.update(time += 100, camera));
  const settle = () => { for (let i = 0; i < 30; i++) tick(); };
  assert.ok(cardFogTransmittance(camera, fog.density, 156) < 0.02);
  settle();
  assert.equal(field.cards.reach, 240, 'the cutoff is hidden but the start of the fade is visible');
  fog.density = 0.06;
  settle();
  assert.equal(field.cards.reach, 240, 'the haze uniform is still clear');
  haze.density.value = fog.density;
  for (const [object, key, value] of [[scene, 'fog', new FogExp2(0, 1)], [scene, 'fogNode', {}],
    [field.cardMaterial, 'fog', false], [budget, 'active', true], [fog, 'density', 0]]) {
    settle();
    assert.equal(field.cardDistance, 156);
    assert.equal(field.cards.reach, 160);
    assert.equal(field.uniforms.farFade.value.x, 126);
    const original = object[key];
    object[key] = value;
    tick();
    assert.equal(field.cards.reach, 240, key);
    assert.equal(field.uniforms.farFade.value.x, 210);
    object[key] = original;
  }
});
