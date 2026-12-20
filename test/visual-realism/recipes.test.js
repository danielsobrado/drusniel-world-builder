// P1 recipe tests (docs/plans/visual-realism/02-material-recipes-2026-12-20.md and the
// P0–P2 vectors of 12-examples-2026-12-20.md). Rows come from the shipped config; the
// synthetic sources and expectations below are fixtures.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import yaml from 'js-yaml';
import { validateVisualRealismConfig } from '../../src/render/realism/validateVisualRealismConfig.js';
import { realismHash } from '../../src/render/realism/realismHash.js';
import { resolveRecipeTable } from '../../src/render/realism/recipes/resolveRecipeTable.js';
import { resolveRecipeFamily } from '../../src/render/realism/recipes/resolveRecipeFamily.js';
import {
  createSignalEvaluator, endGrainRing, familyHeightAndDefect, jointMask, sampleWrapped, usesEndGrain,
} from '../../src/render/realism/recipes/recipeSignals.js';
import {
  bakeSurfaceRecipe, computeSurfaceLevel0, heightNormal, surfaceRecipeIdentity,
} from '../../src/render/realism/recipes/bakeSurfaceRecipe.js';
import {
  buildSurfaceMips, createSurfaceLevel, decodePackedNormal, downsampleSurfaceLevel, mipTexelCount, packSurfaceMips,
} from '../../src/render/realism/recipes/surfaceMips.js';
import { bakeNoiseMask } from '../../src/render/realism/recipes/bakeNoiseMask.js';
import { serializeCanonicalRecipe, sha256Hex } from '../../src/cache/DerivedCacheKey.js';
import { loadNoiseSources } from '../../scripts/lib/visual-surface-sources.mjs';

const root = new URL('../../', import.meta.url);
const shippedP1 = () => validateVisualRealismConfig(
  yaml.load(readFileSync(new URL('config/visual-realism.yaml', root), 'utf8')),
).parameters.P1;
const table = resolveRecipeTable(shippedP1());
const sourceNames = [...new Set(Object.values(table.signals).map(s => s.source))];

function noiseSource(name, side = 64, value = null) {
  const red = new Float64Array(side * side);
  for (let i = 0; i < red.length; i += 1) red[i] = value ?? realismHash(7, name, 'fixture', 'noise', i);
  return { red, side, path: `fixture/${name}.png`, sha256: `${name}-digest` };
}
const syntheticSources = Object.fromEntries(sourceNames.map(name => [name, noiseSource(name)]));
const constantSources = Object.fromEntries(sourceNames.map(name => [name, noiseSource(name, 8, 0.5)]));

test('shipped table: 16 families, 18 variants, every signal and alias resolvable', () => {
  assert.equal(Object.keys(table.families).length, 16);
  assert.equal(table.variants.length, 18);
  assert.deepEqual(table.variants.filter(v => v.modelled).map(v => v.family).sort(), ['cobble', 'roof']);
  for (const family of Object.values(table.families)) {
    for (const name of ['p', 'q', 'f']) assert.ok(family.signals.includes(name), `${family.id} reads ${name}`);
  }
  assert.ok(table.families.copper.signals.includes('b'), 'a defect-only signal is still sourced');
});

test('semantic family: exact first, then alias, otherwise the host keeps its material', () => {
  assert.equal(resolveRecipeFamily('oldTimber', table), 'oldTimber');
  assert.equal(resolveRecipeFamily('timber', table), 'oak');
  assert.equal(resolveRecipeFamily('Stone', table), 'limestone');
  for (const [alias, target] of Object.entries({ wood: 'oak', metal: 'iron', cloth: 'fabric', tile: 'roof', earth: 'soil', mortar: 'plaster' })) {
    assert.equal(resolveRecipeFamily(alias, table), target);
  }
  assert.equal(resolveRecipeFamily('glass', table), null);
  assert.equal(resolveRecipeFamily('', table), null);
});

test('table rejects what would break periodicity or name nothing', () => {
  const mutate = (fn) => {
    const p1 = structuredClone(shippedP1());
    fn(p1);
    return () => resolveRecipeTable(p1);
  };
  assert.throws(mutate((p) => { p.shaping.stoneRows = 5; }), /stoneRows: must be even/);
  assert.throws(mutate((p) => { p.signals.q.scale = [4, 4.5]; }), /signals\.q\.scale\[1\]: must be a positive integer/);
  assert.throws(mutate((p) => { p.families[0].height.moss = 0.1; }), /families\[0\]\.height\.moss: unknown signal/);
  assert.throws(mutate((p) => { p.families[0].defect = 'base'; }), /families\[0\]\.defect: unknown signal/);
  assert.throws(mutate((p) => { p.aliases.slate = 'basalt'; }), /aliases\.slate: names no family/);
  assert.throws(mutate((p) => { p.signals.k.invert = 'yes'; }), /signals\.k\.invert: must be a boolean/);
  assert.throws(mutate((p) => { p.families[2].roughness = 1.4; }), /families\[2\]\.roughness: must lie in \[0, 1\]/);
});

test('wrapped bilinear sampling repeats at 1 and centres on texels', () => {
  const source = noiseSource('perlin', 16);
  for (const [x, y] of [[0.13, 0.71], [0.999, 0.001], [-0.25, 0.4]]) {
    assert.ok(Math.abs(sampleWrapped(source, x, y) - sampleWrapped(source, x + 1, y - 1)) < 1e-12);
  }
  assert.equal(sampleWrapped(source, 3.5 / 16, 5.5 / 16), source.red[5 * 16 + 3], 'a texel centre returns that texel');
});

test('every family repeats exactly at u+1 and v+1', () => {
  for (const variant of table.variants) {
    const family = table.families[variant.family];
    const evaluate = createSignalEvaluator(table, family, syntheticSources, { modelled: variant.modelled });
    for (const [u, v] of [[0.0371, 0.913], [0.5, 0.25], [0.9, 0.0625]]) {
      const base = familyHeightAndDefect(family, evaluate(u, v));
      for (const [du, dv] of [[1, 0], [0, 1], [-1, 2]]) {
        const moved = familyHeightAndDefect(family, evaluate(u + du, v + dv));
        assert.ok(Math.abs(moved.h - base.h) < 1e-9, `${variant.id} h at (${u}+${du}, ${v}+${dv})`);
        assert.ok(Math.abs(moved.z - base.z) < 1e-9, `${variant.id} z`);
      }
    }
  }
});

test('six staggered rows: half-stone offset per row, periodic over the repeat', () => {
  const { shaping } = table;
  const rowCentre = row => (row + 0.5) / shaping.stoneRows;
  assert.equal(jointMask(0, rowCentre(0), shaping), 1, 'row 0 has a head joint at u=0');
  assert.equal(jointMask(0, rowCentre(1), shaping), 0, 'row 1 is mid-stone at u=0');
  assert.equal(jointMask(0.5 / shaping.stoneColumns, rowCentre(1), shaping), 1, 'row 1 joint shifted half a stone');
  assert.equal(jointMask(0.5 / shaping.stoneColumns, rowCentre(0), shaping), 0);
  assert.equal(jointMask(0.3, 0, shaping), 1, 'bed joint at a row boundary');
  for (const u of [0.01, 0.2, 0.61]) {
    for (const v of [0.02, 0.4, 0.97]) assert.ok(Math.abs(jointMask(u, v + 1, shaping) - jointMask(u, v, shaping)) < 1e-12);
  }
});

test('modelled cobble and roof carry no joints and no joint defect', async () => {
  for (const id of ['cobble', 'roof']) {
    const family = table.families[id];
    const evaluate = createSignalEvaluator(table, family, syntheticSources, { modelled: true });
    for (const [u, v] of [[0, 0.5 / table.shaping.stoneRows], [0.3, 0]]) {
      const values = evaluate(u, v);
      assert.equal(values.joint, 0);
      assert.equal(familyHeightAndDefect(family, values).z, 0);
    }
    const flat = await bakeSurfaceRecipe(table, { id, family: id, modelled: false }, syntheticSources, { side: 16 });
    const modelled = await bakeSurfaceRecipe(table, { id: `${id}.modelled`, family: id, modelled: true }, syntheticSources, { side: 16 });
    assert.notEqual(flat.sidecar.payloadDigest, modelled.sidecar.payloadDigest);
    assert.notEqual(flat.sidecar.recipeDigest, modelled.sidecar.recipeDigest);
  }
});

test('end grain: ring frame and selection by grain axis', () => {
  const { shaping } = table;
  assert.equal(usesEndGrain([0, 1, 0], [0, 1, 0], shaping), true);
  assert.equal(usesEndGrain([0, 1, 0], [0, -1, 0], shaping), true);
  assert.equal(usesEndGrain([0, 1, 0], [1, 0, 0], shaping), false);
  const values = { p: 0 };
  assert.ok(Math.abs(endGrainRing(0.5, 0.5, values, shaping) - 1) < 1e-12, 'pith at the cap centre');
  const quarter = 0.25 / shaping.endGrainCycles;
  assert.ok(Math.abs(endGrainRing(0.5 + quarter, 0.5, values, shaping) - 0.5) < 1e-12);
});

test('every row bakes deterministically with the documented layout', async () => {
  const side = 16;
  for (const variant of table.variants) {
    const family = table.families[variant.family];
    const a = await bakeSurfaceRecipe(table, variant, syntheticSources, { side });
    const b = await bakeSurfaceRecipe(table, variant, syntheticSources, { side });
    assert.deepEqual(a.bytes, b.bytes, `${variant.id} deterministic`);
    assert.deepEqual(a.sidecar, b.sidecar);
    assert.equal(a.bytes.byteLength, mipTexelCount(side) * 8);
    assert.equal(a.sidecar.mipCount, 5);
    assert.equal(a.sidecar.P, family.repeatM);
    assert.equal(a.sidecar.D, family.reliefMm);
    assert.equal(a.sidecar.porosity, family.porosityFraction);
    assert.equal(a.sidecar.hasHeight, true, `${variant.id} has relief`);
    assert.equal(a.sidecar.payloadDigest, await sha256Hex(a.bytes));
    const bOffset = mipTexelCount(side) * 4;
    assert.equal(a.bytes[bOffset + 2], Math.floor(255 * family.metallicFraction + 0.5), `${variant.id} metallic`);
    for (let i = 0; i < side * side; i += 1) {
      const [x, y, z] = decodePackedNormal(a.bytes[i * 4], a.bytes[i * 4 + 1]);
      assert.ok(z > 0 && Math.abs(Math.hypot(x, y, z) - 1) < 1e-9);
    }
  }
});

test('flat synthetic height: no relief, flat normal within .006 after 8-bit packing', async () => {
  const variant = { id: 'granite', family: 'granite', modelled: false };
  const level = computeSurfaceLevel0(table, variant, constantSources, 8);
  for (let i = 0; i < 64; i += 1) assert.deepEqual([level.nx[i], level.ny[i], level.nz[i]], [-0, -0, 1]);
  const { bytes, sidecar } = await bakeSurfaceRecipe(table, variant, constantSources, { side: 8 });
  assert.equal(sidecar.hasHeight, false, 'a constant height is a placeholder, never relief');
  assert.deepEqual([bytes[0], bytes[1]], [128, 128]);
  const [x, y, z] = decodePackedNormal(bytes[0], bytes[1]);
  assert.ok(Math.hypot(x, y, z - 1) < 0.006);
});

test('worked vector: relief normal, cavity and B bytes', () => {
  const side = 3;
  const H = new Float64Array([0.5, 0.5, 0.5, 0.4, 0.5, 0.6, 0.5, 0.5, 0.5]);
  // heightNormal uses s = P/side; scale P so that s = 1/512 as in the 512² vector.
  const n = heightNormal(H, side, 1, 1, side / 512, 8);
  const length = Math.hypot(0.4096, 0, 1);
  assert.ok(Math.abs(n[0] + 0.4096 / length) < 1e-12);
  assert.equal(n[1], -0);
  assert.ok(Math.abs(n[2] - 1 / length) < 1e-12);
  const level = createSurfaceLevel(1);
  Object.assign(level, { nx: [0], ny: [0], nz: [1], H: [0.5], C: [0], gain: [1], R: [0.79], m: [0], AO: [1] });
  const bytes = packSurfaceMips([level], 1.25);
  assert.deepEqual([...bytes.subarray(4, 8)], [204, 201, 0, 255]);
  assert.deepEqual([...bytes.subarray(0, 2)], [128, 128], 'flat north-facing normal');
});

test('mips: sizes from the worked vector, roughness by fourth power, +Z fallback', () => {
  assert.equal(mipTexelCount(512), 349525);
  assert.equal(mipTexelCount(512) * 8, 2796200);
  assert.equal(mipTexelCount(512) * 8 * 4, 11184800);
  assert.equal(mipTexelCount(512) * 8 * table.variants.length, 50331600);
  const level = createSurfaceLevel(2);
  level.nx.set([1, -1, 0, 0]);
  level.nz.set([0, 0, 0, 0]);
  level.R.set([0.2, 0.4, 0.6, 0.8]);
  level.H.set([0, 0.25, 0.5, 1]);
  const half = downsampleSurfaceLevel(level);
  assert.deepEqual([half.nx[0], half.ny[0], half.nz[0]], [0, 0, 1], 'cancelling normals fall back to +Z');
  assert.ok(Math.abs(half.R[0] - ((0.2 ** 4 + 0.4 ** 4 + 0.6 ** 4 + 0.8 ** 4) / 4) ** 0.25) < 1e-12);
  assert.equal(half.H[0], 0.4375);
  assert.equal(buildSurfaceMips(createSurfaceLevel(8)).length, 4);
  assert.throws(() => buildSurfaceMips(createSurfaceLevel(6)), /power of two/);
});

test('changing one source invalidates exactly the recipes that read it', async () => {
  const digest = async (sources, id) => sha256Hex(serializeCanonicalRecipe(
    surfaceRecipeIdentity(table, { id, family: id, modelled: false }, sources, 16)));
  const changed = { ...syntheticSources, vein: { ...syntheticSources.vein, sha256: 'vein-edited' } };
  for (const family of Object.values(table.families)) {
    const readsVein = family.signals.includes('b');
    const before = await digest(syntheticSources, family.id);
    const after = await digest(changed, family.id);
    assert.equal(before !== after, readsVein, `${family.id} ${readsVein ? 'must' : 'must not'} rebake`);
  }
  assert.ok(table.families.marble.signals.includes('b'));
  assert.ok(!table.families.limestone.signals.includes('b'));
});

test('missing source blocks its recipe', () => {
  const { vein, ...withoutVein } = syntheticSources;
  assert.ok(vein);
  assert.throws(() => createSignalEvaluator(table, table.families.marble, withoutVein), /noise source vein is missing/);
  assert.doesNotThrow(() => createSignalEvaluator(table, table.families.limestone, withoutVein));
});

test('shared mask tile packs three noises into linear RGB with mips', async () => {
  const sources = { perlin: noiseSource('perlin', 4), cracks: noiseSource('cracks', 4), streak: noiseSource('streak', 4) };
  const { bytes, sidecar } = await bakeNoiseMask(['perlin', 'cracks', 'streak'], sources);
  assert.equal(bytes.byteLength, (16 + 4 + 1) * 4);
  assert.equal(sidecar.mipCount, 3);
  assert.equal(bytes[0], Math.floor(255 * sources.perlin.red[0] + 0.5));
  assert.equal(bytes[1], Math.floor(255 * sources.cracks.red[0] + 0.5));
  assert.equal(bytes[3], 255);
  await assert.rejects(bakeNoiseMask(['perlin', 'cracks'], sources), /three channels/);
});

test('source loader takes the first byte-sorted PNG, checks 512² and reports what is missing', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'visual-surface-sources-'));
  try {
    mkdirSync(join(dir, 'noise', 'small'), { recursive: true });
    mkdirSync(join(dir, 'noise', 'empty'), { recursive: true });
    const sharp = (await import('sharp')).default;
    writeFileSync(join(dir, 'noise', 'small', 'a.png'), await sharp({ create: { width: 8, height: 8, channels: 3, background: '#808080' } }).png().toBuffer());
    const { sources, missing } = await loadNoiseSources(dir, 'noise', ['small', 'empty', 'absent']);
    assert.deepEqual(Object.keys(sources), []);
    assert.match(missing.small, /8x8, not 512²/);
    assert.match(missing.empty, /no PNG/);
    assert.match(missing.absent, /no PNG/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  const library = await loadNoiseSources(new URL('.', root).pathname.replace(/^\/([A-Za-z]:)/, '$1'), table.noiseLibrary, ['perlin']);
  assert.equal(library.sources.perlin.path, `${table.noiseLibrary}/perlin/perlin-01.png`);
  assert.equal(library.sources.perlin.side, 512);
  assert.match(library.sources.perlin.sha256, /^[0-9a-f]{64}$/);
});
