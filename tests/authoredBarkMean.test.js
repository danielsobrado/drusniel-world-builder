import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three/webgpu';
import { authoredBarkMean } from '../src/editor/stylized/forest/TreeBarkMaterial.js';
import { BARK_PROFILE_COLORS } from '../src/editor/stylized/lod/treeAtlasColors.js';

const round = (color) => color.toArray().map((v) => +v.toFixed(5));

test('a bark-profile trunk dresses the profile\'s measured mean as its shader does', () => {
  const source = { color: new THREE.Color(1, 0, 0) };
  const mean = authoredBarkMean({ source, barkTextures: { profile: 'p' },
    atlasColor: null, profileColors: { p: { decoded: [0.2, 0.4, 0], height: 0.4 } } });
  // mix(source, decoded * 1.38, 0.72) * (height * 0.64 + 0.48)
  const shade = 0.4 * 0.64 + 0.48;
  assert.deepEqual(round(mean), [shade * (0.28 + 0.72 * 0.2 * 1.38), shade * 0.72 * 0.4 * 1.38, 0].map((v) => +v.toFixed(5)));
  assert.equal(authoredBarkMean({ source, barkTextures: { profile: 'unmeasured' }, profileColors: {} }), null);
});

test('a textured white-factor bark-profile trunk falls back to warm wood tint instead of washing out with white', () => {
  const source = { color: new THREE.Color('#ffffff'), map: {} };
  const profileColors = { p: { decoded: [0.2, 0.1, 0.05], height: 0.5 } };
  const texturedMean = authoredBarkMean({ source, barkTextures: { profile: 'p' }, atlasColor: null, profileColors });
  const fallbackMean = authoredBarkMean({ source: {}, barkTextures: { profile: 'p' }, atlasColor: null, profileColors });
  assert.deepEqual(round(texturedMean), round(fallbackMean));
});

test('an atlas trunk averages its quartiles under the source colour; an unmeasured atlas gives none', () => {
  const source = { color: new THREE.Color(0.5, 1, 1), map: {} };
  assert.deepEqual(round(authoredBarkMean({ source, atlasColor: [[0.2, 0.2, 0.2], [0.4, 0.6, 0.2]] })), [0.15, 0.4, 0.2]);
  assert.equal(authoredBarkMean({ source, atlasColor: null }), null);
  assert.deepEqual(round(authoredBarkMean({ source: { color: new THREE.Color(0.5, 1, 1) } })), [0.5, 1, 1]);
});

test('every bark profile is measured', async () => {
  const { BARK_PROFILES } = await import('../src/editor/stylized/forest/ProceduralBarkTextures.js');
  assert.deepEqual(Object.keys(BARK_PROFILE_COLORS).sort(), Object.keys(BARK_PROFILES).sort());
});
