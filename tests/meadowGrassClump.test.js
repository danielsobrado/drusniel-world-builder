import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import yaml from 'js-yaml';
import * as THREE from 'three/webgpu';
import { uniform } from 'three/tsl';

import { meadowTrial } from '../src/config/VisualFinish.js';
import { MEADOW_GRASS_DEFAULTS, resolveMeadowGrassConfig } from '../src/editor/stylized/meadow/meadowGrassConfig.js';
import { createMeadowTemplate } from '../src/editor/stylized/meadow/meadowGrassGeometry.js';
import {
  LOD_ORDER, bandStemCount, grassTrianglesPerBlade, lodBandVectors,
} from '../src/editor/stylized/meadow/meadowGrassLayout.js';
import { createMeadowBladeMaterial } from '../src/editor/stylized/meadow/meadowBladeMaterial.js';
import { createMeadowUniforms } from '../src/editor/stylized/meadow/meadowUniforms.js';
import { GrassTuning } from '../src/editor/stylized/GrassTuning.js';
import { buildShader } from '../test/helpers/buildShader.js';

const settingsFor = (blades) => resolveMeadowGrassConfig({ ...MEADOW_GRASS_DEFAULTS, clump: { blades } });

test('clump mode keeps every band\'s blade count and caps its detail; 1 blade leaves the carpet as the finish sets it', () => {
  const control = settingsFor(1);
  assert.deepEqual(control.lod, meadowTrial(MEADOW_GRASS_DEFAULTS.lod, MEADOW_GRASS_DEFAULTS.clump).lod);
  for (const blades of [4, 8, 16]) {
    const settings = settingsFor(blades);
    for (const band of LOD_ORDER) {
      const controlBlades = bandStemCount(8, control.lod[band].density);
      const stems = bandStemCount(8, settings.lod[band].density, blades);
      assert.ok(stems * blades <= controlBlades && stems * blades > controlBlades - blades,
        `${band} × ${blades}: ${stems * blades} blades vs ${controlBlades}`);
      assert.equal(settings.lod[band].detail, Math.min(control.lod[band].detail, settings.clump.maxDetail));
    }
    // The material retires stems by these counts: they must match the templates'.
    const vectors = lodBandVectors(settings);
    LOD_ORDER.forEach((band, index) => {
      assert.equal(vectors[index][1], bandStemCount(8, settings.lod[band].density, blades));
    });
  }
});

test('a clump template holds blades × the blade\'s triangles and tags every vertex with its blade, deterministically', () => {
  const clump = { blades: 8, radius: 0.12 };
  const build = () => createMeadowTemplate({ detail: 3, count: 1250, tileSize: 8, lodDetails: [3, 3, 2], clump });
  const geometry = build();
  assert.equal(geometry.instanceCount, 1250);
  assert.equal(geometry.userData.meadow.triangles, 8 * grassTrianglesPerBlade(3));
  assert.equal(geometry.userData.meadow.blades, 8);
  const tags = geometry.getAttribute('clumpBlade');
  assert.equal(tags.count, geometry.getAttribute('position').count);
  assert.equal(geometry.getAttribute('bladeProfile').count, tags.count);
  const perBlade = tags.count / 8;
  for (let member = 0; member < 8; member += 1) {
    const first = member * perBlade;
    const reach = Math.hypot(tags.getX(first), tags.getY(first));
    assert.ok(reach <= clump.radius + 1e-6);
    for (let vertex = first; vertex < first + perBlade; vertex += 1) {
      assert.equal(tags.getX(vertex), tags.getX(first));
      assert.equal(tags.getW(vertex), tags.getW(first));
    }
  }
  const again = build();
  for (const name of ['position', 'clumpBlade', 'instancePosition', 'instanceRotation', 'instanceData']) {
    assert.deepEqual([...again.getAttribute(name).array], [...geometry.getAttribute(name).array], name);
  }
  assert.equal(createMeadowTemplate({ detail: 3, count: 4, tileSize: 8 }).getAttribute('clumpBlade'), undefined);
});

test('the clumped blade material compiles to WGSL and the control shader never reads the clump attribute', () => {
  const editorCfg = yaml.load(readFileSync(new URL('../editor.config.yaml', import.meta.url), 'utf8'));
  const stylized = editorCfg.stylizedSurface;
  const tuning = new GrassTuning(stylized);
  const compile = (blades) => {
    const settings = resolveMeadowGrassConfig({ ...stylized.grass.meadow, clump: { blades } });
    const material = createMeadowBladeMaterial({
      uniforms: createMeadowUniforms(settings),
      tuning: tuning.uniforms,
      config: stylized,
      sunDirection: uniform(new THREE.Vector3(0.4, 0.8, 0.3)),
      bandCount: 3,
      handoff: true,
      tileSize: settings.tileSize,
    });
    const template = createMeadowTemplate({ detail: 3, count: 4, tileSize: 8, lodDetails: [2, 1], clump: settings.clump });
    const geometry = new THREE.InstancedBufferGeometry();
    for (const name of ['position', 'uv', 'bladeProfile', 'clumpBlade', 'instancePosition', 'instanceRotation', 'instanceData']) {
      const attribute = template.getAttribute(name);
      if (attribute) geometry.setAttribute(name, attribute);
    }
    geometry.setAttribute('instanceTile', new THREE.InstancedBufferAttribute(new Float32Array(16), 4));
    geometry.index = template.index;
    geometry.instanceCount = 4;
    return buildShader(new THREE.Mesh(geometry, material));
  };
  const clumped = compile(8);
  assert.ok(clumped.vertexShader.includes('clumpBlade'));
  assert.ok(clumped.fragmentShader.length > 0);
  const control = compile(1);
  assert.ok(!control.vertexShader.includes('clumpBlade'));
  assert.ok(!control.fragmentShader.includes('clumpBlade'));
});
