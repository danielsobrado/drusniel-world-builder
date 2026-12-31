// P0 contract tests (docs/plans/visual-realism/01-contracts-2026-12-20.md and the
// P0–P2 vectors of 12-examples-2026-12-20.md).
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import yaml from 'js-yaml';
import { luminance, mix, positiveMod, sat, smoothRamp, splitTilePhase } from '../../src/render/realism/realismMath.js';
import { digestCanonical, fnv1a32, realismHash, realismHashBits, realismHashGpu } from '../../src/render/realism/realismHash.js';
import { VISUAL_FEATURES, validateVisualRealismConfig } from '../../src/render/realism/validateVisualRealismConfig.js';
import { parseVisualOverrides } from '../../src/render/realism/parseVisualOverrides.js';
import { describeVisualCapabilities, resolveVisualProfile } from '../../src/render/realism/resolveVisualProfile.js';
import { resolveTerrainVisualProfile } from '../../src/render/realism/resolveTerrainVisualProfile.js';

const root = new URL('../../', import.meta.url);
const shipped = () => yaml.load(readFileSync(new URL('config/visual-realism.yaml', root), 'utf8'));
const fixture = (patch = {}) => ({
  schemaVersion: 1,
  enabled: true,
  profile: 'auto',
  features: Object.fromEntries(VISUAL_FEATURES.map(f => [f, true])),
  limits: {
    desktop: { extraMiB: 8, uploadKiB: 64, workerJobs: 2, surfaces: 4, localProbes: 2, fxSlots: 64 },
    reduced: { extraMiB: 4, uploadKiB: 32, workerJobs: 1, surfaces: 2, localProbes: 1, fxSlots: 32 },
    fallback: { extraMiB: 2, uploadKiB: 16, workerJobs: 1, surfaces: 1, localProbes: 0, fxSlots: 16 },
  },
  ...patch,
});
const webgpu = (quality = 'high') => describeVisualCapabilities({ backend: 'webgpu' }, { quality });
const webgl = () => describeVisualCapabilities({ backend: 'webgl' }, { quality: 'low' });

test('shipped config validates and matches the P0 schema', () => {
  const config = validateVisualRealismConfig(shipped());
  assert.equal(config.schemaVersion, 1);
  assert.deepEqual(Object.keys(config.features).sort(), [...VISUAL_FEATURES].sort());
  assert.deepEqual(config.limits.desktop, { extraMiB: 96, uploadKiB: 512, workerJobs: 2, surfaces: 4, localProbes: 2, fxSlots: 1024 });
  assert.ok(Object.isFrozen(config.limits.desktop));
});

test('validation rejects with YAML path and actual value', () => {
  const cases = [
    [null, /\(root\): must be a mapping/],
    ['not: [valid', /\(root\): must be a mapping/],
    [fixture({ extra: 1 }), /extra: unknown key/],
    [fixture({ schemaVersion: 2 }), /schemaVersion: must be 1 \(got 2\)/],
    [fixture({ profile: 'ultra' }), /profile: must be auto/],
    [fixture({ features: { ...fixture().features, sparkle: true } }), /features\.sparkle: unknown key/],
    [fixture({ features: { ...fixture().features, relief: 'yes' } }), /features\.relief: must be a boolean \(got "yes"\)/],
  ];
  const limits = structuredClone(fixture().limits);
  limits.reduced.extraMiB = -1;
  cases.push([fixture({ limits }), /limits\.reduced\.extraMiB: must not be negative \(got -1\)/]);
  const unordered = structuredClone(fixture().limits);
  unordered.fallback.fxSlots = 999;
  cases.push([fixture({ limits: unordered }), /limits\.fallback\.fxSlots: must not exceed limits\.reduced\.fxSlots/]);
  const nonInteger = structuredClone(fixture().limits);
  nonInteger.desktop.surfaces = 2.5;
  cases.push([fixture({ limits: nonInteger }), /limits\.desktop\.surfaces: must be an integer/]);
  const params = (rows) => fixture({ parameters: { P2: rows } });
  cases.push(
    [params({ row: { gain: Number.NaN } }), /parameters\.P2\.row\.gain: must be a finite number/],
    [params({ row: { coverFraction: 1.2 } }), /coverFraction: must lie in \[0, 1\] \(got 1\.2\)/],
    [params({ row: { tileSide: 300 } }), /tileSide: must be a power of two \(got 300\)/],
    [params({ row: { costMs: -0.1 } }), /costMs: must not be negative/],
    [params({ row: { fadeRange: [5, 2] } }), /fadeRange: range must be ordered/],
    [params({ rows: [{ id: 'a' }, { id: 'a' }] }), /rows\[1\]\.id: duplicate row ID \(got "a"\)/],
    [fixture({ parameters: { P12: {} } }), /parameters\.P12: unknown phase/],
  );
  for (const [source, pattern] of cases) assert.throws(() => validateVisualRealismConfig(source), pattern);
});

test('auto profile follows backend and existing quality, never an adapter name', () => {
  const config = validateVisualRealismConfig(fixture());
  assert.equal(resolveVisualProfile(config, webgpu('high')).tier, 'desktop');
  assert.equal(resolveVisualProfile(config, webgpu('ultra')).tier, 'desktop');
  assert.equal(resolveVisualProfile(config, webgpu('medium')).tier, 'reduced');
  assert.equal(resolveVisualProfile(config, describeVisualCapabilities({ backend: 'webgpu' }, { quality: 'low', qaProfile: 'desktop' })).tier, 'desktop');
  const gl = resolveVisualProfile(config, webgl());
  assert.equal(gl.tier, 'fallback');
  assert.deepEqual(gl.limits, config.limits.fallback);
  const unknown = resolveVisualProfile(config, describeVisualCapabilities(null));
  assert.equal(unknown.tier, 'fallback');
  assert.equal(unknown.features.atmosphere, false);
  assert.ok(unknown.reasons.includes('atmosphere:half-float-filtering-unproven'));
  const named = resolveVisualProfile(config, { ...webgpu('medium'), adapter: 'NVIDIA GeForce RTX 5090' });
  assert.equal(named.tier, 'reduced');
});

test('config and runtime overrides may only lower the profile', () => {
  assert.equal(resolveVisualProfile(validateVisualRealismConfig(fixture({ profile: 'reduced' })), webgpu()).tier, 'reduced');
  const raised = resolveVisualProfile(validateVisualRealismConfig(fixture({ profile: 'desktop' })), webgl());
  assert.equal(raised.tier, 'fallback');
  assert.ok(raised.reasons.includes('profile:config-desktop-above-capability'));
  const config = validateVisualRealismConfig(fixture());
  const ignored = resolveVisualProfile(config, webgpu('medium'), parseVisualOverrides('?realismProfile=desktop'));
  assert.equal(ignored.tier, 'reduced');
  assert.ok(ignored.reasons.includes('profile:override-desktop-ignored-raise'));
  assert.equal(resolveVisualProfile(config, webgpu(), parseVisualOverrides('?realismProfile=fallback')).tier, 'fallback');
  assert.equal(resolveVisualProfile(config, webgpu(), parseVisualOverrides('', { mobile: true })).tier, 'reduced');
  const off = resolveVisualProfile(config, webgpu(), parseVisualOverrides('?realismOff=relief,%20bogus,relief'));
  assert.equal(off.features.relief, false);
  assert.equal(off.features.optics, true);
  assert.ok(off.reasons.includes('override:unknown-feature-bogus'));
  assert.equal(parseVisualOverrides('?realismQa=desktop').qaProfile, 'desktop');
});

test('all-off is one canonical profile whether disabled by config, override or every switch', () => {
  const byConfig = resolveVisualProfile(validateVisualRealismConfig(fixture({ enabled: false })), webgpu());
  const byOverride = resolveVisualProfile(validateVisualRealismConfig(fixture()), webgl(), parseVisualOverrides('?realism=0'));
  for (const profile of [byConfig, byOverride]) {
    assert.equal(profile.enabled, false);
    assert.equal(profile.tier, 'off');
    assert.equal(profile.limits, null);
    assert.ok(VISUAL_FEATURES.every(f => profile.features[f] === false));
  }
  assert.equal(byConfig.digest, byOverride.digest);
  const switches = Object.fromEntries(VISUAL_FEATURES.map(f => [f, false]));
  const allSwitchesOff = resolveVisualProfile(validateVisualRealismConfig(fixture({ features: switches })), webgpu());
  assert.equal(allSwitchesOff.enabled, false);
  assert.ok(VISUAL_FEATURES.every(f => allSwitchesOff.features[f] === false));
});

test('profile is frozen and its digest ignores key order but not values', () => {
  const config = validateVisualRealismConfig(fixture());
  const a = resolveVisualProfile(config, webgpu());
  assert.ok(Object.isFrozen(a) && Object.isFrozen(a.features) && Object.isFrozen(a.reasons));
  const reordered = fixture();
  reordered.features = Object.fromEntries(Object.entries(reordered.features).reverse());
  reordered.limits = Object.fromEntries(Object.entries(reordered.limits).reverse());
  assert.equal(resolveVisualProfile(validateVisualRealismConfig(reordered), webgpu()).digest, a.digest);
  assert.notEqual(resolveVisualProfile(config, webgpu(), parseVisualOverrides('?realismOff=relief')).digest, a.digest);
  assert.match(a.digest, /^[0-9a-f]{8}$/);
  assert.equal(digestCanonical({ b: 1, a: [1, 2] }), digestCanonical({ a: [1, 2], b: 1 }));
});

test('shared conventions', () => {
  assert.equal(sat(-1), 0);
  assert.equal(sat(2), 1);
  assert.equal(smoothRamp(0, 1, 0.5), 0.5);
  assert.equal(1 - smoothRamp(0, 1, 0.25), 1 - 0.15625);
  assert.throws(() => smoothRamp(1, 1, 0), /a < b/);
  assert.equal(mix(2, 4, 0.25), 2.5);
  assert.ok(Math.abs(luminance(1, 1, 1) - 1) < 1e-12);
});

test('tiling phase: negative wrap, 4096 m rebase and 10^7 m', () => {
  assert.equal(positiveMod(-0.25, 1), 0.75);
  const before = splitTilePhase(4096, 12.5, 24);
  assert.equal(before.phase, 4.5);
  const after = splitTilePhase(4096 + 4096, 4096 + 12.5 - 8192, 24);
  assert.equal(after.local, -4083.5);
  assert.ok(Math.abs(after.phase - 4.5) < 1e-6);
  const far = splitTilePhase(1e7, 0.75, 24);
  assert.ok(Math.abs(far.phase - positiveMod(1e7 + 0.75, 24)) < 1e-6);
  assert.ok(far.originPhase >= 0 && far.originPhase < 24, 'the shader only ever sees a phase below the period');
});

function referenceHash(values) {
  let h = 2166136261;
  for (const value of values) {
    const bytes = Buffer.from(String(value), 'utf8');
    const prefix = Buffer.alloc(4);
    prefix.writeUInt32LE(bytes.length);
    for (const byte of [...prefix, ...bytes]) h = Math.imul(h ^ byte, 16777619) >>> 0;
  }
  return h;
}

test('object hash: length-prefixed UTF-8 FNV-1a, double and 24-bit GPU forms', () => {
  const args = [1337, 'town:ilondar/7', 'limestone', 'wear', 3];
  const bits = realismHashBits(...args);
  assert.equal(bits, referenceHash(args));
  assert.equal(realismHash(...args), bits / 4294967296);
  assert.equal(realismHashGpu(...args), Math.floor(bits / 256) / 16777216);
  assert.equal(fnv1a32(new Uint8Array()), 2166136261);
  assert.equal(realismHashBits(1, 'ä', 'f', 'p', 0), referenceHash([1, 'ä', 'f', 'p', 0]), 'UTF-8 bytes, not UTF-16 units');
  assert.notEqual(realismHashBits(1, 'ab', 'c', 'p', 0), realismHashBits(1, 'a', 'bc', 'p', 0), 'length prefix separates fields');
  assert.notEqual(realismHashBits(1, 'o', 'f', 'p', 0), realismHashBits(1, 'o', 'f', 'p', 1));
  assert.throws(() => realismHash(1, 'o', 'f', 'p', 0.5), /integer/);
  for (let i = 0; i < 64; i += 1) {
    const h = realismHash(1, `recipe-${i}`, 'f', 'p', -i);
    assert.ok(h >= 0 && h < 1);
  }
});

test('terrain wiring resolves from the loaded block and the water quality tier', () => {
  const source = validateVisualRealismConfig(fixture());
  const stylized = { water: { qualityTier: 'ultra' }, visualRealism: { source, overrides: parseVisualOverrides('') } };
  assert.equal(resolveTerrainVisualProfile(stylized, { backend: 'webgpu' }).tier, 'desktop');
  assert.equal(resolveTerrainVisualProfile({ water: { qualityTier: 'low' }, visualRealism: stylized.visualRealism }, { backend: 'webgpu' }).tier, 'reduced');
  assert.equal(resolveTerrainVisualProfile({}, { backend: 'webgpu' }), null);
});

test('off parity: no render consumer outside the profile wiring and the listed, parity-tested ones', () => {
  const cwd = fileURLToPath(root);
  // Each consumer below lands with its own off-parity test:
  // town kit (P2) → test/visual-realism/surface.test.js.
  // terrain ground relief → test/walking-view.test.js.
  // The P10 ambient emission takes only the shared hash and draws nothing itself: it
  // emits through an injected function (test/visual-realism/effects.test.js).
  const allowed = new Set(['src/config/loadEditorConfig.js', 'src/editor/InfiniteTerrainView.js',
    'src/editor/materials/TerrainGroundRelief.js', 'src/editor/towns/TownKitRealism.js', 'src/editor/towns/TownRealismSource.js',
    'src/editor/vfx/ambient/ambientEmission.js']);
  let listed = '';
  try {
    listed = execFileSync('git', ['grep', '-l', '--untracked', 'render/realism/', '--', 'src'], { cwd, encoding: 'utf8' });
  } catch (error) {
    if (error.status !== 1) throw error;
  }
  const importers = listed.split('\n').filter(Boolean).filter(path => !path.startsWith('src/render/realism/'));
  assert.deepEqual(importers.filter(path => !allowed.has(path)), [],
    'a realism feature that reaches a material must land with its own off-parity test');
  const loader = readFileSync(new URL('src/config/loadEditorConfig.js', root), 'utf8');
  assert.match(loader, /config\/visual-realism\.yaml\?compiled/);
  assert.match(loader, /validateVisualRealismConfig\(structuredClone\(visualRealismSource\)\)/);
});
