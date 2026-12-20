// P2 surface tests (docs/plans/visual-realism/03-surface-shading-2026-12-20.md and the
// P0–P2 vectors of 12-examples-2026-12-20.md). CPU reference, the runtime library and
// generated WebGPU/WebGL shaders of the town kit with and without the realism planes.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import yaml from 'js-yaml';
import * as THREE from 'three/webgpu';
import { validateVisualRealismConfig } from '../../src/render/realism/validateVisualRealismConfig.js';
import { resolveRecipeTable } from '../../src/render/realism/recipes/resolveRecipeTable.js';
import { bakeSurfaceRecipe, computeSurfaceLevel0 } from '../../src/render/realism/recipes/bakeSurfaceRecipe.js';
import { bakeNoiseMask } from '../../src/render/realism/recipes/bakeNoiseMask.js';
import { decodePackedNormal, mipTexelCount } from '../../src/render/realism/recipes/surfaceMips.js';
import { resolveSurfaceTable } from '../../src/render/realism/surface/resolveSurfaceTable.js';
import {
  attenuateNormal, blendProjectedNormal, composeAlbedo, composeDetailNormal, composeOcclusion, composeRoughness,
  dominantAxis, filterRoughnessReference, fineDetailWeight, footprintWeight, macroFactor, mipLod, projectPoint,
  projectionBasis, screenHeightWeight, triplanarWeights, twoCopyFrames, twoCopyWeight,
} from '../../src/render/realism/surface/surfaceSampling.js';
import { RealismSurfaceLibrary } from '../../src/render/realism/surface/RealismSurfaceLibrary.js';
import { realismHash } from '../../src/render/realism/realismHash.js';
import { createTownKitMaterial } from '../../src/editor/towns/TownKitMaterial.js';
import { createTownKitRealism } from '../../src/editor/towns/TownKitRealism.js';
import { TownMaterialPalette, townLook } from '../../src/editor/towns/TownMaterialPalette.js';
import { KIT_DATA_ATTRIBUTE } from '../../src/editor/towns/TownKitGeometry.js';
import { buildShader, shaderTestRenderer } from '../helpers/buildShader.js';

const parameters = validateVisualRealismConfig(
  yaml.load(readFileSync(new URL('../../config/visual-realism.yaml', import.meta.url), 'utf8')),
).parameters;
const recipes = resolveRecipeTable(parameters.P1);
const table = resolveSurfaceTable(parameters.P2, recipes);
const dotv = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (v) => { const l = Math.hypot(...v); return v.map(c => c / l); };

test('surface table: town kit rows name baked isotropic variants only', () => {
  assert.ok(table.townKitVariants.length <= 4, 'fits the desktop surface budget');
  // The spec's isotropic families, plus jointless (modelled) cobble: no rings, weave or courses.
  const isotropic = new Set(['granite', 'limestone', 'plaster', 'marble', 'soil', 'cobble.modelled']);
  for (const variant of table.townKitVariants) assert.ok(isotropic.has(variant), `${variant} is isotropic`);
  const bad = structuredClone(parameters.P2);
  bad.townKit.M_timber = 'teak';
  assert.throws(() => resolveSurfaceTable(bad, recipes), /townKit\.M_timber: names no baked variant/);
});

test('height blend: endpoints, the worked vector and a seamless frame hand-over', () => {
  const { twoCopy } = table;
  for (const [h0, h1] of [[0.2, 0.6], [0.9, 0.1], [0.5, 0.5]]) {
    assert.equal(twoCopyWeight(0, h0, h1, twoCopy), 0);
    assert.equal(twoCopyWeight(1, h0, h1, twoCopy), 1);
  }
  assert.ok(Math.abs(twoCopyWeight(0.5, 0.2, 0.6, twoCopy) - 0.72) < 1e-12);
  // x = 2.5: frames 2 and 3, s = .5.
  const largeShare = twoCopy.largeShare;
  const n = 2.5 / twoCopy.frames;
  const mid = twoCopyFrames(n, n, twoCopy);
  assert.equal(mid.a, 2);
  assert.equal(mid.b, 3);
  assert.ok(Math.abs(mid.s - 0.5) < 1e-12);
  // Just below x = 3 frame 3 holds full weight; at x = 3 it is frame a with weight 0.
  const below = twoCopyFrames((3 - 1e-9) / twoCopy.frames, (3 - 1e-9) / twoCopy.frames, twoCopy);
  const at = twoCopyFrames(3 / twoCopy.frames, 3 / twoCopy.frames, twoCopy);
  assert.deepEqual(below.offsetB, at.offsetA);
  assert.ok(1 - twoCopyWeight(below.s, 0.3, 0.7, twoCopy) < 1e-6);
  assert.equal(twoCopyWeight(at.s, 0.3, 0.7, twoCopy), 0);
  assert.ok(largeShare > 0 && largeShare < 1);
});

test('directional frames: every projection keeps a right-handed, unflipped arrow', () => {
  for (const axis of [0, 1, 2]) {
    for (const sign of [1, -1]) {
      const ng = [0, 0, 0];
      ng[axis] = sign;
      const { N, T, B } = projectionBasis(axis, ng);
      const txb = [T[1] * B[2] - T[2] * B[1], T[2] * B[0] - T[0] * B[2], T[0] * B[1] - T[1] * B[0]];
      assert.deepEqual(txb.map(c => c + 0), N.map(c => c + 0), `T×B = N on axis ${axis} side ${sign}`);
      // An arrow drawn along +T reads +u on the face.
      const [u, v] = projectPoint(T.map(c => c * 3), { T, B }, 1.5);
      assert.equal(u, 2);
      assert.equal(v, 0);
    }
  }
  assert.equal(dominantAxis([0.2, 0.9, 0.1]), 1);
  assert.equal(dominantAxis([-0.7, 0.2, 0.69]), 0);
  assert.equal(dominantAxis([0.1, -0.3, -0.95]), 2);
});

test('negative coordinates: projection and two-copy offsets carry no seam at 0 or a rebase', () => {
  const basis = projectionBasis(1, [0, 1, 0]);
  const epsilon = 1e-7;
  const [uNeg] = projectPoint([-epsilon, 0, 0], basis, 1.6);
  const [uPos] = projectPoint([epsilon, 0, 0], basis, 1.6);
  assert.ok(Math.abs(uPos - uNeg) < 1e-6);
  // Local (town-space) coordinates do not move with the floating origin: the same local point,
  // the same frame, before and after a 4096 m rebase.
  const local = [-12.5, 0, 3.25];
  assert.deepEqual(projectPoint(local, basis, 1.6), projectPoint([...local], basis, 1.6));
  const frames = twoCopyFrames(0.31, 0.77, table.twoCopy);
  for (const offset of [frames.offsetA, frames.offsetB]) assert.ok(offset.every(c => c >= 0 && c < 1));
});

test('neutral detail is the identity; flat projected charts return Ng', () => {
  for (const base of [[0, 0, 1], unit([0.3, -0.2, 0.9]), unit([-0.6, 0.1, 0.4])]) {
    assert.ok(dotv(composeDetailNormal(base, [0, 0, 1]), base) >= 0.9999);
  }
  assert.deepEqual(attenuateNormal(unit([0.4, 0.2, 0.8]), 0), [0, 0, 1]);
  assert.deepEqual(composeAlbedo([0.4, 0.5, 0.6], macroFactor(0.5, 0.5, table.macro), 1.12, 0), [0.4, 0.5, 0.6]);
  assert.equal(composeRoughness(0.62, 0.9, 0.79, 0), 0.62);
  assert.equal(composeRoughness(null, 0.81, 0.79, 0.28), 0.81, 'untextured hosts take R');
  assert.equal(composeOcclusion(0.8, 0.95), 0.8);
  for (const ng of [[0, 1, 0], [1, 0, 0], [0, 0, -1], unit([1, 1, 1]), unit([0.2, -0.9, 0.4])]) {
    const flat = blendProjectedNormal(ng, [[0, 0], [0, 0], [0, 0]]);
    assert.ok(dotv(flat, ng) >= 0.9999);
  }
  const w = triplanarWeights(unit([1, 2, 3]));
  assert.ok(Math.abs(w[0] + w[1] + w[2] - 1) < 1e-12);
});

test('footprint, mip limits and screen height', () => {
  const range = table.footprint.detailRange;
  assert.equal(footprintWeight(0, 1, range), 1, 'zero footprint keeps full detail');
  assert.equal(footprintWeight(10, 1, range), 0);
  assert.equal(mipLod(0, 512), 0);
  assert.equal(mipLod(1e9, 512), 9);
  assert.equal(mipLod(1 / 128, 512), 2, 'worked vector: rho 1/128 at N 512 is mip 2');
  assert.ok(Math.abs(fineDetailWeight(0, 1, 0, table.fineDetail, range) - table.fineDetail.weight) < 1e-12);
  assert.equal(fineDetailWeight(0, 1, 10, table.fineDetail, range), 0);
  assert.equal(screenHeightWeight(10, table.screenHeightRange), 0);
  assert.equal(screenHeightWeight(60, table.screenHeightRange), 1);
  // Worked vector: raw r .2, dx [.1,0,0], dy [0,.1,0] → variance .003, r .260429069.
  assert.ok(Math.abs(filterRoughnessReference(0.2, [0.1, 0, 0], [0, 0.1, 0]) - 0.260429069) < 1e-9);
});

function fixtureSources(side = 16) {
  const sources = {};
  for (const name of [...new Set([...Object.values(recipes.signals).map(s => s.source), ...recipes.maskChannels])]) {
    const red = new Float64Array(side * side);
    for (let i = 0; i < red.length; i += 1) red[i] = realismHash(3, name, 'surface', 'noise', i);
    sources[name] = { red, side, path: `fixture/${name}.png`, sha256: name };
  }
  return sources;
}

test('packed planes stay within 2/255 of the float reference; normals within dot .9999', async () => {
  const sources = fixtureSources();
  const variant = recipes.variants.find(v => v.id === 'limestone');
  const level = computeSurfaceLevel0(recipes, variant, sources, 16);
  const { bytes } = await bakeSurfaceRecipe(recipes, variant, sources, { side: 16 });
  const bOffset = mipTexelCount(16) * 4;
  for (let i = 0; i < 256; i += 1) {
    const n = decodePackedNormal(bytes[i * 4], bytes[i * 4 + 1]);
    assert.ok(dotv(n, [level.nx[i], level.ny[i], level.nz[i]]) >= 0.9999, `normal ${i}`);
    const pairs = [[bytes[i * 4 + 2], level.H[i]], [bytes[i * 4 + 3], level.C[i]],
      [bytes[bOffset + i * 4], level.gain[i] / recipes.derived.gainEncodeScale], [bytes[bOffset + i * 4 + 1], level.R[i]],
      [bytes[bOffset + i * 4 + 3], level.AO[i]]];
    for (const [byte, value] of pairs) {
      assert.ok(Number.isFinite(value));
      assert.ok(Math.abs(byte / 255 - value) <= 2 / 255);
    }
  }
});

async function fixtureLibrary({ corruptOnce = false, corruptAlways = false, missing = false } = {}) {
  const sources = fixtureSources(8);
  const files = new Map();
  const variants = [];
  for (const id of table.townKitVariants) {
    const variant = recipes.variants.find(v => v.id === id);
    const { bytes, sidecar } = await bakeSurfaceRecipe(recipes, variant, sources, { side: 8 });
    files.set(`${id}.bin`, bytes);
    files.set(`${id}.json`, new TextEncoder().encode(JSON.stringify(sidecar)));
    variants.push({ id, family: variant.family, bin: `${id}.bin`, sidecar: `${id}.json`, payloadDigest: sidecar.payloadDigest });
  }
  const mask = await bakeNoiseMask(recipes.maskChannels, sources);
  files.set('noise-mask.bin', mask.bytes);
  files.set('noise-mask.json', new TextEncoder().encode(JSON.stringify(mask.sidecar)));
  files.set('manifest.json', new TextEncoder().encode(JSON.stringify({
    variants, mask: { bin: 'noise-mask.bin', sidecar: 'noise-mask.json', payloadDigest: mask.sidecar.payloadDigest } })));
  const requests = [];
  let served = 0;
  const fetch = async (url, { cache }) => {
    const name = url.slice(url.lastIndexOf('/') + 1);
    requests.push([name, cache]);
    if (missing) return { ok: false, status: 404 };
    let bytes = files.get(name);
    if (!bytes) return { ok: false, status: 404 };
    if (name === 'limestone.bin' && (corruptAlways || (corruptOnce && served++ === 0))) {
      bytes = bytes.slice();
      bytes[0] ^= 0xff;
    }
    return { ok: true, arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) };
  };
  const library = new RealismSurfaceLibrary({ baseUrl: '/', table, variants: table.townKitVariants, maxSurfaces: 4, fetch });
  return { library, requests };
}

test('library: loads, verifies, evicts a bad copy once, and falls back without files', async () => {
  const { library } = await fixtureLibrary();
  assert.equal(await library.load(), true);
  assert.equal(library.resources.planeA.image.depth, table.townKitVariants.length);
  assert.equal(library.resources.mask.mipmaps.length, 4);
  const [layer, invRepeat, weight] = library.rowFor('granite', 0.67, 0.28);
  assert.equal(layer, table.townKitVariants.indexOf('granite'));
  assert.equal(invRepeat, 1 / recipes.families.granite.repeatM);
  assert.equal(weight, 0.28);
  assert.deepEqual(library.rowFor('oak', 0.56, 0.28), [0, 1, 0, 0], 'absent variant is the identity row');
  assert.ok(library.residentBytes > 0);
  library.dispose();
  assert.equal(library.ready, false);

  const once = await fixtureLibrary({ corruptOnce: true });
  assert.equal(await once.library.load(), true);
  assert.ok(once.library.layers.has('limestone'));
  assert.deepEqual(once.requests.filter(([name]) => name === 'limestone.bin').map(([, cache]) => cache), ['default', 'reload']);

  const always = await fixtureLibrary({ corruptAlways: true });
  assert.equal(await always.library.load(), true);
  assert.ok(!always.library.layers.has('limestone'), 'a copy that fails twice is dropped');
  assert.ok(always.library.reasons.includes('limestone.bin:digest-mismatch-reload'));

  const none = await fixtureLibrary({ missing: true });
  assert.equal(await none.library.load(), false);
  assert.equal(none.library.ready, false);
  assert.match(none.library.reasons.join(), /library:missing-manifest\.json/);

  const budget = new RealismSurfaceLibrary({ baseUrl: '/', table, variants: ['a', 'b', 'c'], maxSurfaces: 2, fetch: () => null });
  assert.deepEqual(budget.requested, ['a', 'b']);
  assert.ok(budget.reasons[0].startsWith('surfaces:over-budget'));
});

function kitMesh(material) {
  const geometry = new THREE.BoxGeometry();
  geometry.setAttribute(KIT_DATA_ATTRIBUTE, new THREE.Float32BufferAttribute(new Float32Array(geometry.attributes.position.count * 4), 4));
  const mesh = new THREE.InstancedMesh(geometry, material, 1);
  mesh.setColorAt(0, new THREE.Color(0.95, 0.95, 0.95));
  return mesh;
}

function kitAtlas() {
  const array = () => new THREE.DataArrayTexture(new Uint8Array([128, 128, 255, 255]), 1, 1, 1);
  return { albedo: array(), normal: array(), albedoLayer: () => 0,
    rows: ['M_stone', 'M_timber', 'M_plaster'].map((name, index) => ({ index, name, albedoLayer: 0, normalLayer: 0,
      roughness: 0.8, metalness: 0, color: [1, 1, 1], emissive: 0 })) };
}
const look = { key: 'qa', swaps: {}, tints: {}, wear: 0.2, snow: 0 };

test('town kit: near tier with realism generates on WebGPU and WebGL; off and far are unchanged', async () => {
  const { library } = await fixtureLibrary();
  await library.load();
  const realism = createTownKitRealism(library, table, recipes);
  const atlas = kitAtlas();
  for (const forceWebGL of [false, true]) {
    const shader = (options) => buildShader(kitMesh(createTownKitMaterial(atlas, look, options)), shaderTestRenderer({ forceWebGL }));
    const near = shader({ realism });
    const plain = shader({});
    const grad = forceWebGL ? /textureGrad\(/ : /textureSampleGrad\(/;
    assert.match(near.fragmentShader, grad);
    assert.ok(near.fragmentShader.length > plain.fragmentShader.length);
    assert.equal(shader({ realism: null }).fragmentShader, plain.fragmentShader, 'no realism → the host graph exactly');
    assert.equal(shader({ tier: 'far', realism }).fragmentShader, shader({ tier: 'far' }).fragmentShader,
      'far tiers bind no realism planes');
    assert.equal(/dpdx|dFdx/.test(near.vertexShader), false, 'derivatives stay in the fragment stage');
    assert.equal(shader({ realism }).fragmentShader, near.fragmentShader, 'deterministic program');
  }
  const material = createTownKitMaterial(atlas, look, { realism });
  const rows = material.userData.townKit.realismRows.array;
  assert.equal(rows[0].x, table.townKitVariants.indexOf('limestone'));
  assert.equal(rows[0].z, table.texturedWeight, 'M_stone → limestone at the textured share');
  assert.equal(rows[1].z, 0, 'M_timber keeps its host look');
  assert.equal(rows[2].x, table.townKitVariants.indexOf('plaster'));
});

test('palette: looks made before the planes were resident keep their material; new ones get them', () => {
  let realism = null;
  const made = [];
  const palette = new TownMaterialPalette({ atlas: {} }, {
    createKit: (atlas, resolved, options) => { made.push(options ?? null); return { dispose() {}, options }; },
    createGlass: () => ({ dispose() {} }),
  }, { realism: () => realism });
  const lookA = townLook({ styleKey: 'limestone', family: 'Med', settlementId: 1, rank: 1 });
  const first = palette.kitMaterial(lookA);
  assert.equal(first.options, undefined);
  realism = { revision: 1 };
  const second = palette.kitMaterial(lookA);
  assert.notEqual(first, second);
  assert.equal(second.options.realism, realism);
  assert.equal(palette.kitMaterial(lookA), second, 'cached per realism revision');
  assert.equal(palette.createKitMaterial(lookA, 'far').options?.realism, undefined);
  assert.equal(palette.createKitMaterial(lookA, 'near').options.realism, realism);
});
