import assert from 'node:assert/strict';
import test from 'node:test';
import { Group, Scene } from 'three/webgpu';
import { ReflectionShadowRegistry } from '../src/render/reflections/ReflectionShadowRegistry.js';
import { appendReflectionExclusions, applyReflectionParticipation } from '../src/render/visibility/RenderPassParticipation.js';
import { validateStylizedLodConfig } from '../src/config/validateStylizedLodConfig.js';
import { readFileSync } from 'node:fs';
import yaml from 'js-yaml';

const loadEditorConfig = () => yaml.load(readFileSync(new URL('../editor.config.yaml', import.meta.url), 'utf8'));

test('a planar-only layer leaves the cube capture and stays in the planar one', () => {
  const scene = new Scene();
  const registry = new ReflectionShadowRegistry(scene);
  try {
    const planarOnly = applyReflectionParticipation(new Group(), 'planar');
    const omitted = applyReflectionParticipation(new Group(), 'none');
    const kept = applyReflectionParticipation(new Group(), 'all');
    scene.add(planarOnly, omitted, kept);
    const cube = [];
    assert.equal(appendReflectionExclusions(registry, cube, 'cube'), 2);
    assert.ok(cube.includes(planarOnly) && cube.includes(omitted) && !cube.includes(kept));
    const planar = [];
    assert.equal(appendReflectionExclusions(registry, planar, 'planar'), 1);
    assert.ok(planar[0] === omitted);
  } finally { registry.dispose(); }
});

test('reflection participation defaults to both captures and rejects unknown modes', () => {
  const group = applyReflectionParticipation(new Group());
  assert.equal(group.userData.excludeFromReflection, false);
  assert.equal(group.userData.excludeFromCubeReflection, false);
  assert.throws(() => applyReflectionParticipation(new Group(), 'cube'), RangeError);
});

test('the editor config validates each detail layer reflection mode', () => {
  const config = loadEditorConfig();
  assert.equal(config.stylizedSurface.groundDetails.reflection, 'planar');
  assert.doesNotThrow(() => validateStylizedLodConfig(config));
  config.stylizedSurface.forestDebris.reflection = 'mirror';
  assert.throws(() => validateStylizedLodConfig(config), /forestDebris\.reflection/);
});
