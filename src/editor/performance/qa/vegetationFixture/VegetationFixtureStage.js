import { FIXTURE_SCENES } from './fixtureLayout.js';
import { createVegetationFixtureDocument, fixtureCameraPose } from './fixtureWorld.js';
import { VegetationFixtureScene } from './VegetationFixtureScene.js';

export const VEGETATION_FIXTURE_WORLD = 'vegetation-fixture';
const HIDE_ATTEMPTS = 6;

/**
 * Hiding reaches only the meshes that exist when it is called, and scatter keeps arriving while the
 * scene settles: hide again after each settle until one brings nothing new, or the shot is no evidence.
 */
export async function keepLayersHidden(qa, names) {
  if (!names.length) return;
  const hidden = Object.fromEntries(names.map(name => [name, false]));
  qa.setLayers(hidden);
  for (let attempt = 0; attempt < HIDE_ATTEMPTS; attempt++) {
    await qa.settle({ minimumMs: 2000 });
    if (qa.setLayers(hidden).added === 0) return;
  }
  throw new Error('Hidden fixture layers kept receiving new meshes.');
}

/**
 * Loads the flat fixture world once, then stages one scene at a fixed hour with weather off:
 * places it, cuts to its camera, hides the layers it keeps out of the scored ground, settles,
 * and returns the scene's description for the scorer.
 */
export async function stageVegetationFixture(qa, { scene, hour = 12, day } = {}) {
  const definition = FIXTURE_SCENES[scene];
  if (!definition) throw new Error(`Unknown vegetation fixture scene ${scene}.`);
  if (!Number.isFinite(hour)) throw new Error('A fixture scene needs a finite hour.');
  qa.vegetationFixture?.dispose();
  qa.vegetationFixture = null;
  if (qa.world !== VEGETATION_FIXTURE_WORLD) {
    qa.setRunPhase?.('loading vegetation fixture');
    await qa.editor.controller.loadDocument(createVegetationFixtureDocument(qa.editor.controller.toDocument()));
    qa.world = VEGETATION_FIXTURE_WORLD;
  }
  await qa.setLighting({ hour, day, weather: 'off', weatherIntensity: 0 });
  await qa.cut(fixtureCameraPose(definition.camera));
  const staged = qa.vegetationFixture = new VegetationFixtureScene(qa.editor, scene, definition);
  if (definition.hideLayers.length) qa.setLayers(Object.fromEntries(definition.hideLayers.map(name => [name, false])));
  await qa.settle({ minimumMs: 6000 });
  await qa.settleLighting();
  staged.applyFog();
  // A collision world that attached during the load replaced our feed: wrap it and let V02 re-certify.
  if (staged.ensureCasters()) await qa.settle({ minimumMs: 2000 });
  await keepLayersHidden(qa, definition.hideLayers);
  return staged.describe();
}
