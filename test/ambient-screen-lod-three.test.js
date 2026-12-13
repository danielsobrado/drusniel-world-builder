import assert from 'node:assert/strict';
import test from 'node:test';
import { float, vec3 } from 'three/tsl';
import { AmbientParticleField } from '../src/editor/stylized/ambient/AmbientParticleField.js';
import { resolveAmbientEffectsConfig } from '../src/editor/stylized/ambient/ambientEffectsConfig.js';
import { buildShader } from './helpers/buildShader.js';

test('ambient screen LOD generates WGSL with both instance geometry paths', () => {
  const config = resolveAmbientEffectsConfig({ fields: { mote: { count: 8, area: 20, screenLod: true } } });
  for (const enabled of [false, true]) {
    for (const matrixFree of [false, true]) {
      const field = new AmbientParticleField({
        name: 'mote', settings: config.fields[0], ground: { heightNode: () => float(0) },
        levels: {}, light: { sun: vec3(1), sky: vec3(0.5) }, sun: vec3(0, 1, 0),
        matrixFree, discBillboards: matrixFree, screenLod: enabled ? config.screenLod : null,
      });
      try {
        assert.equal(Boolean(field.screenLod), enabled);
        assert.equal(field.drawCount, 8);
        const shader = buildShader(field.mesh);
        assert.match(shader.vertexShader, /@vertex/);
        assert.doesNotMatch(shader.vertexShader, /\b(?:NaN|undefined)\b/);
      } finally {
        field.dispose();
      }
    }
  }
});
