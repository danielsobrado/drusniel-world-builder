import assert from 'node:assert/strict';
import test from 'node:test';
import { Group, Mesh } from 'three/webgpu';
import { WorldVisualLayerControls } from '../src/editor/performance/qa/WorldVisualVegetation.js';

test('debris, shore, aquatic and town can each be hidden alone for a cost ablation', () => {
  const view = () => { const root = new Group(); root.add(new Mesh()); return { root }; };
  const surface = { forestDebrisView: view(), shoreLifeView: view(), aquaticPlantView: view() };
  const views = { debris: surface.forestDebrisView, shore: surface.shoreLifeView, aquatic: surface.aquaticPlantView, town: view() };
  const controls = new WorldVisualLayerControls({ stylizedSurface: surface, terrainView: { settlementView: views.town } });
  const mask = name => views[name].root.children[0].layers.mask;
  for (const hidden of Object.keys(views)) {
    controls.set({ [hidden]: false });
    for (const name of Object.keys(views)) assert.equal(mask(name), name === hidden ? 0 : 1, `${name} while ${hidden} is hidden`);
  }
  controls.restore();
  for (const name of Object.keys(views)) assert.equal(mask(name), 1);
  assert.throws(() => controls.set({ nonsense: false }), /Unknown visual layer/);
});
