import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three/webgpu';
import { float, vec3 } from 'three/tsl';

import { withRingStormSnow } from '../src/editor/materials/TerrainRingStormSnow.js';
import { stormSnowCoverUniform } from '../src/editor/weather/storm/stormGroundUniforms.js';
import { SNOW_GROUND_COLOR } from '../src/editor/stylized/snowDeposition.js';
import { evaluateShaderNode } from './helpers/evaluateShaderNode.js';

const close = (actual, expected) => actual.forEach((v, i) => assert.ok(Math.abs(v - expected[i]) < 1e-5, `${actual} vs ${expected}`));

// The snow field's own cover is the GPU texture; with the field off it is this uniform.
test('the terrain rings take a storm\'s snow over their baked cover, and none without a storm', () => {
  const grass = [0.2, 0.3, 0.1];
  const snow = new THREE.Color(SNOW_GROUND_COLOR).toArray();
  const before = stormSnowCoverUniform.value;
  try {
    stormSnowCoverUniform.value = 0;
    close(evaluateShaderNode(withRingStormSnow(vec3(...grass), float(0), stormSnowCoverUniform).color), grass);
    stormSnowCoverUniform.value = 1;
    const full = withRingStormSnow(vec3(...grass), float(0), stormSnowCoverUniform);
    close(evaluateShaderNode(full.color), snow);
    assert.equal(evaluateShaderNode(full.snow), 1);
    // Ground the bake already whitened half-way keeps its own colour for that half.
    const baked = withRingStormSnow(vec3(...grass), float(0.5), stormSnowCoverUniform);
    close(evaluateShaderNode(baked.color), grass.map((g, i) => g + (snow[i] - g) * 0.5));
  } finally {
    stormSnowCoverUniform.value = before;
  }
});
