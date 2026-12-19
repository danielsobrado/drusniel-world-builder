import assert from 'node:assert/strict';
import test from 'node:test';
import { float, uniform, vec3 } from 'three/tsl';

import { LUMA, canopyFillWeightCpu, canopyFilter, canopyFilterCpu } from '../../src/editor/stylized/forest/canopyFill.js';
import { DEFAULT_VEGETATION_RESPONSE_SETTINGS } from '../../src/editor/stylized/forest/vegetationResponseSettings.js';
import { evaluateShaderNode as evaluate } from '../helpers/evaluateShaderNode.js';

const sky = DEFAULT_VEGETATION_RESPONSE_SETTINGS.sky;
const luma = v => v.reduce((sum, c, i) => sum + c * LUMA[i], 0);
const GREEN = [0.12, 0.42, 0.09];
const SKY = [0.55, 0.62, 0.78];
const NOON = { canopy: 0.9, sunY: 0.9, overcast: 0, snow: 0, outdoor: 1 };
const maxShift = (a, b) => Math.max(...a.map((v, i) => Math.abs(v - b[i]) / Math.max(b[i], 1e-5)));

test('full canopy at noon leans the sky toward the leaf colour, luminance kept, shift capped', () => {
  const out = canopyFilterCpu(SKY, GREEN, NOON, sky);
  assert.ok(Math.abs(luma(out) - luma(SKY)) / luma(SKY) <= 0.005, 'luminance error ≤ 0.5%');
  assert.ok(maxShift(out, SKY) <= sky.maxChannelShift + 1e-9, 'channel shift ≤ 18%');
  assert.ok(out[1] / out[2] > SKY[1] / SKY[2], 'green gains on blue');
  assert.ok(out[0] < SKY[0] || out[2] < SKY[2], 'red or blue gives way');
});

test('a saturated canopy hits the per-channel cap, and the luminance error stays bounded', () => {
  const out = canopyFilterCpu(SKY, [0.01, 0.9, 0.0], { ...NOON, canopy: 1 }, { ...sky, share: 1 });
  assert.ok(maxShift(out, SKY) <= sky.maxChannelShift + 1e-9);
  assert.ok(Math.abs(luma(out) - luma(SKY)) / luma(SKY) <= 0.005 + 1e-9);
});

test('zero coupling is the identity within 1e-6', () => {
  const cases = [
    { ...NOON, canopy: 0 },
    { ...NOON, canopy: sky.minCanopy },
    { ...NOON, sunY: 0 },
    { ...NOON, sunY: -0.3 },
    { ...NOON, snow: 1 },
    { ...NOON, outdoor: 0 },
  ];
  for (const context of cases) {
    const out = canopyFilterCpu(SKY, GREEN, context, sky);
    out.forEach((v, i) => assert.ok(Math.abs(v - SKY[i]) <= 1e-6, JSON.stringify(context)));
  }
  assert.deepEqual(canopyFilterCpu(SKY, GREEN, NOON, { ...sky, share: 0 }), SKY);
});

test('neutral, black, missing and invalid inputs return S', () => {
  const grey = canopyFilterCpu(SKY, [0.2, 0.2, 0.2], NOON, sky);
  grey.forEach((v, i) => assert.ok(Math.abs(v - SKY[i]) < 1e-6, 'neutral canopy changes nothing'));
  assert.deepEqual(canopyFilterCpu([0, 0, 0], GREEN, NOON, sky), [0, 0, 0]);
  assert.deepEqual(canopyFilterCpu(SKY, [0, 0, 0], NOON, sky), SKY, 'missing palette');
  assert.deepEqual(canopyFilterCpu(SKY, [Number.NaN, 0, 0], NOON, sky), SKY);
  assert.deepEqual(canopyFilterCpu(SKY, GREEN, { ...NOON, canopy: Number.NaN }, sky), SKY);
  assert.deepEqual(canopyFilterCpu([1, 1], GREEN, NOON, sky), [1, 1]);
});

test('overcast scales the weight by overcastScale, wet changes nothing by itself', () => {
  const clear = canopyFillWeightCpu(NOON, sky);
  assert.ok(Math.abs(canopyFillWeightCpu({ ...NOON, overcast: 1 }, sky) - clear * sky.overcastScale) < 1e-12);
  assert.ok(clear > 0 && clear <= sky.share);
  const half = canopyFillWeightCpu({ ...NOON, snow: 0.5 }, sky);
  assert.ok(Math.abs(half - clear * 0.5) < 1e-12, 'storm snow fades the tint linearly');
});

test('the border fades with canopy, monotonically', () => {
  let previous = -1;
  for (let c = 0; c <= 1.0001; c += 0.05) {
    const weight = canopyFillWeightCpu({ ...NOON, canopy: c }, sky);
    assert.ok(weight >= previous - 1e-12);
    previous = weight;
  }
});

test('the TSL graph matches the reference', () => {
  const uniforms = Object.fromEntries(Object.entries(sky).map(([key, value]) => [key, uniform(value)]));
  const contexts = [NOON, { ...NOON, canopy: 0.4 }, { ...NOON, overcast: 1 }, { ...NOON, snow: 0.3 }, { ...NOON, sunY: 0.1 }, { ...NOON, outdoor: 0 }];
  const colours = [GREEN, [0.2, 0.2, 0.2], [0.01, 0.9, 0], [0, 0, 0]];
  for (const context of contexts) for (const C of colours) for (const S of [SKY, [0, 0, 0], [0.02, 0.01, 0.3]]) {
    const node = canopyFilter(vec3(...S), vec3(...C), Object.fromEntries(Object.entries(context).map(([k, v]) => [k, float(v)])), uniforms);
    const gpu = evaluate(node);
    const cpu = canopyFilterCpu(S, C, context, sky);
    gpu.forEach((v, i) => assert.ok(Math.abs(v - cpu[i]) < 1e-6, `${JSON.stringify({ S, C, context })}: ${gpu} vs ${cpu}`));
  }
});

test('negative control: swapping the canopy and sky inputs breaks the green-shift expectation', () => {
  const swapped = canopyFilterCpu(GREEN, SKY, NOON, sky);
  assert.ok(!(swapped[1] / swapped[2] > GREEN[1] / GREEN[2]), 'a swapped connection must not pass the green check');
});

// --- Field: palette, companion texture and WSC integration -------------------------------
import { buildCanopyFillPalette } from '../../src/editor/stylized/forest/canopyFillPalette.js';
import { configureVegetationResponse, vegetationResponseSelectorFromLocation } from '../../src/editor/stylized/forest/vegetationResponse.js';
import { createWscCanopyBuild } from '../../src/editor/stylized/groundContact/wscCanopyBuild.js';
import { WscRebuildCache } from '../../src/editor/stylized/groundContact/wscRebuildCache.js';
import { WSC_CANOPY_BYTES, releaseWscCanopyTexture, wscCanopyTexture, writeWscCanopyTexel } from '../../src/editor/stylized/worldSurfaceContext/WscCanopyCompanion.js';

const arm = mode => configureVegetationResponse(undefined, { selector: vegetationResponseSelectorFromLocation({ search: `?qaVisual=1&vegetationResponse=${mode}` }, true), log: { info() {} } });

test('the palette prefers the ramp body, then the canopy colour, else neutral, decoded to linear once', () => {
  const palette = buildCanopyFillPalette({
    vegetationRamp: { 5: { shadow: '#000000', body: '#3f8f34', sun: '#ffffff' } },
    canopy: { 5: '#ff0000', 6: '#699c3e', 40: '#4a7a55' },
  });
  assert.equal(palette.sources[5], 'vegetationRamp.body');
  assert.equal(palette.sources[6], 'canopy');
  assert.equal(palette.sources[40], 'canopy', 'custom IDs 32-254 resolve from their own rows');
  assert.equal(palette.sources[7], 'neutral');
  assert.deepEqual([...palette.linear.slice(21, 24)], [0.5, 0.5, 0.5]);
  const green = [...palette.linear.slice(15, 18)];
  assert.ok(green[1] > green[0] && green[1] > green[2]);
  assert.ok(green[1] < 0x8f / 255, 'linear, not the sRGB byte value');
  assert.equal(buildCanopyFillPalette(null).sources.every(source => source === 'neutral'), true);
  assert.notEqual(palette.revision, buildCanopyFillPalette(null).revision);
  const autumn = buildCanopyFillPalette({ canopy: { 6: '#699c3e' } }, { season: rgb => [rgb[1], rgb[0], rgb[2]] });
  assert.ok(autumn.linear[18] > autumn.linear[19], 'the season transform applies before use');
});

test('companion texels: invalid ones are zero, valid ones carry the palette and no sun permission', () => {
  const bytes = Uint8Array.from([10, 20, 30, 40, 50, 60]);
  const buffer = new Uint8Array(8).fill(9);
  writeWscCanopyTexel(buffer, 0, bytes, 1, true);
  writeWscCanopyTexel(buffer, 4, bytes, 1, false);
  assert.deepEqual([...buffer], [40, 50, 60, 0, 0, 0, 0, 0]);
  writeWscCanopyTexel(buffer, 0, bytes, 257, true);
  assert.deepEqual([...buffer.slice(0, 3)], [40, 50, 60], 'tile IDs wrap like the soil table');
});

test('the companion exists only while a provider reads it, within the 65,536-byte budget', () => {
  releaseWscCanopyTexture();
  arm('off');
  const cache = new WscRebuildCache(128);
  assert.equal(createWscCanopyBuild({}, cache), null);
  assert.equal(wscCanopyTexture(), null, 'off allocates no texture');
  arm('V03');
  assert.equal(createWscCanopyBuild({}, cache), null, 'an effect that reads no field allocates nothing');
  arm('V02');
  const build = createWscCanopyBuild({ biomeLooks: { canopy: { 6: '#699c3e' } } }, cache);
  assert.ok(build, 'V02 alone still gets the field it reads');
  assert.equal(build.texture.image.data.byteLength, WSC_CANOPY_BYTES);
  assert.equal(WSC_CANOPY_BYTES, 65536);
  assert.equal(build.build.byteLength, WSC_CANOPY_BYTES);
  assert.equal(cache.canopy, build.texture.image.data, 'the published buffer is the reuse source');
  releaseWscCanopyTexture();
  assert.equal(wscCanopyTexture(), null);
  arm('off');
});

test('a palette revision change invalidates WSC reuse; storing publishes the companion', () => {
  const cache = new WscRebuildCache(4);
  const published = new Uint8Array(4 * 4 * 4);
  cache.attachCanopy(published, 'a');
  const sized = n => new (n === 'geo' ? Uint16Array : Uint8Array)(4 * 4 * 4);
  cache.store({ originX: 0, originZ: 0, noiseVersion: 0, signatures: new Map(), geo: sized('geo'), base: sized(), eco: sized(),
    heights: new Float64Array(16), canopy: new Uint8Array(64).fill(7) });
  assert.equal(cache.valid, true);
  assert.equal(published[0], 7, 'store wrote the published texture data');
  cache.attachCanopy(published, 'a');
  assert.equal(cache.valid, true, 'same palette keeps reuse');
  cache.attachCanopy(published, 'b');
  assert.equal(cache.valid, false, 'a new palette rebuilds every texel');
});

// --- Receiver routing ----------------------------------------------------------------------
import { buildingShadeEmission, groundFillLight, rockShadeEmission, treeBarkEmission, understorySurfaceEmission } from '../../src/editor/stylized/forest/foliageLight.js';
import { vegetationResponseState } from '../../src/editor/stylized/forest/vegetationResponse.js';

/** Every texture a node graph reads, found by walking its node fields. */
function texturesIn(root) {
  const seen = new Set(), names = new Set();
  const walk = value => {
    if (!value || typeof value !== 'object' || seen.has(value)) return;
    seen.add(value);
    if (value.isTexture) { names.add(value.name); return; }
    if (Array.isArray(value)) { value.forEach(walk); return; }
    if (!value.isNode && !value.isTextureNode) return;
    for (const key of Object.keys(value)) if (!['parents', '_cacheKey'].includes(key)) walk(value[key]);
  };
  walk(root);
  return names;
}
const receivers = () => ({
  ground: groundFillLight(vec3(0.2, 0.2, 0.2), float(0.9)),
  bark: treeBarkEmission(vec3(0.3, 0.25, 0.2)),
  rock: rockShadeEmission(vec3(0.25, 0.25, 0.25)),
  understory: understorySurfaceEmission(vec3(0.2, 0.4, 0.15)),
  building: buildingShadeEmission(vec3(0.5, 0.45, 0.4)),
});

test('off: no receiver reads the canopy field, and no companion texture exists', () => {
  arm('off');
  for (const [name, node] of Object.entries(receivers())) {
    assert.equal(texturesIn(node).has('wsc-canopy-companion'), false, name);
  }
  assert.equal(wscCanopyTexture(), null);
  assert.deepEqual(vegetationResponseState().consumers, {});
});

test('V01: every routed receiver reads the canopy field and records its consumer', () => {
  arm('V01');
  for (const [name, node] of Object.entries(receivers())) {
    assert.equal(texturesIn(node).has('wsc-canopy-companion'), true, name);
  }
  const families = vegetationResponseState().consumers.V01;
  for (const family of ['ground', 'barkAmbient', 'rockAmbient', 'understoryAmbient', 'buildingAmbient']) {
    assert.ok(families.includes(family) || (family === 'buildingAmbient' && families.includes('building')), `${family} in ${families}`);
  }
  arm('off');
  assert.equal(wscCanopyTexture(), null, 'turning the provider off frees the texture');
});

test('negative control: an effect other than V01 leaves the receivers untouched', () => {
  arm('V03');
  for (const node of Object.values(receivers())) assert.equal(texturesIn(node).has('wsc-canopy-companion'), false);
  arm('off');
});

test('outdoor people and animals take the canopy fill at their root while V01 is on, and nothing while off', async () => {
  const { createWorldPersonMaterial } = await import('../../src/editor/people/worldPersonMaterial.js');
  arm('off');
  const plain = createWorldPersonMaterial();
  assert.equal(plain.emissiveNode, null, 'off builds no fill term');
  arm('V01');
  const lit = createWorldPersonMaterial();
  assert.ok(lit.emissiveNode, 'V01 lays the canopy fill on the body');
  assert.ok(vegetationResponseState().consumers.V01.includes('people'));
  plain.dispose(); lit.dispose();
  arm('off');
});
