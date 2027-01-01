import assert from 'node:assert/strict';
import test from 'node:test';
import { createCinematicRainField } from '../src/editor/weather/CinematicRainField.js';
import { createSnowfallField } from '../src/editor/weather/snowfall/SnowfallField.js';
import { indoorShelter } from '../src/editor/stylized/ambient/indoorShelter.js';

/** Whether anything that places a vertex of a material reads a node. */
function reads(material, wanted) {
  let found = false;
  for (const node of [material.vertexNode, material.positionNode]) node?.traverse((child) => { if (child === wanted) found = true; });
  return found;
}

test('rain and snow know the building round the viewer, and fall outside it only', () => {
  for (const field of [createCinematicRainField(), createSnowfallField()]) {
    const mesh = field.mesh ?? field.object ?? field, { material } = mesh;
    assert.ok(reads(material, indoorShelter.extent) && reads(material, indoorShelter.placement), material.name);
  }
});
