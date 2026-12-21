import assert from 'node:assert/strict';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import yaml from 'js-yaml';

import {
  DEFAULT_VEGETATION_RESPONSE_SETTINGS,
  VEGETATION_RESPONSE_IDS,
  parseVegetationResponseSettings,
  vegetationResponseDigest,
} from '../../src/editor/stylized/forest/vegetationResponseSettings.js';
import { parseVegetationResponseSelection, resolveVegetationResponse } from '../../src/editor/stylized/forest/vegetationResponseSelection.js';
import {
  configureVegetationResponse,
  markVegetationResponseConsumer,
  setVegetationResponseOverride,
  vegetationResponseEnabled,
  vegetationResponseProvider,
  vegetationResponseSelectorFromLocation,
  vegetationResponseSettings,
  vegetationResponseState,
  vegetationResponseUniform,
} from '../../src/editor/stylized/forest/vegetationResponse.js';
import { parseVegetationResponseArgs } from '../../scripts/lib/vegetation-response/cli.mjs';
import { validateVegetationResponseManifest } from '../../scripts/lib/vegetation-response/manifest.mjs';
import { planPerfRuns, planVisualCaptures } from '../../scripts/lib/vegetation-response/plan.mjs';
import { applyVegetationReleaseIds, parseVegetationReleaseIds, vegetationReleaseDigest } from '../../scripts/lib/vegetation-response/release.mjs';
import { withVegetationResponse } from '../../scripts/lib/vegetation-response/url.mjs';

const root = new URL('../../', import.meta.url);
const configText = readFileSync(new URL('editor.config.yaml', root), 'utf8');
const configured = yaml.load(configText).stylizedSurface.vegetationResponse;
// The rows switched on by the user's decision of 2026-12-19 (queue item 68); V04 waits for its
// impostor rebake (queue item 70). V02 re-enabled 2026-12-20 after native verification on fb3c6db5; V01 off
// since its native perf gate failed on 2026-12-21 (queue item 68).
const SHIPPED = Object.freeze(['V02', 'V03', 'V05', 'V06', 'V07', 'V08', 'V09']);
// The same block with every effect off: the legacy path the `off` arm and absent config share.
const disabled = { ...configured, enabled: false, features: Object.fromEntries(VEGETATION_RESPONSE_IDS.map(id => [id, false])) };
const disabledText = configText.replace(
  /^( {2}vegetationResponse:\r?\n {4}enabled: )true(\r?\n {4}features: )\{[^}\n]*\}/m,
  `$1false$2{${VEGETATION_RESPONSE_IDS.map(id => `${id}: false`).join(', ')}}`,
);
assert.notEqual(disabledText, configText, 'the vegetationResponse block opens with enabled and features');
const manifest = yaml.load(readFileSync(new URL('config/qa/vegetation-response.yaml', root), 'utf8'));
const looks = JSON.parse(readFileSync(new URL('scripts/fixtures/environment-look-shots.json', root), 'utf8'));
const quiet = { info() {} };
const at = (search, dev = true) => vegetationResponseSelectorFromLocation({ search }, dev);
const clone = value => structuredClone(value);

test('a disabled configuration builds no binding: no control uniform exists before a graph asks', () => {
  configureVegetationResponse(disabled, { selector: at(''), log: quiet });
  const state = vegetationResponseState();
  assert.deepEqual(state.uniforms, []);
  assert.deepEqual(state.consumers, {});
  assert.equal(state.activePath, 'legacy');
  assert.equal(state.fallbackReason, 'disabled in config');
});

test('the checked-in block is the proposed defaults, with the shipped rows on', () => {
  const parsed = parseVegetationResponseSettings(configured);
  assert.equal(vegetationResponseDigest(parseVegetationResponseSettings(disabled)), vegetationResponseDigest(DEFAULT_VEGETATION_RESPONSE_SETTINGS));
  assert.equal(parsed.enabled, true);
  assert.deepEqual(VEGETATION_RESPONSE_IDS.filter(id => parsed.features[id]), SHIPPED);
});

test('absence disables every effect, and a partial block keeps the other defaults', () => {
  assert.equal(parseVegetationResponseSettings(undefined).enabled, false);
  const partial = parseVegetationResponseSettings({ sky: { share: 0.2 } });
  assert.equal(partial.sky.share, 0.2);
  assert.equal(partial.sky.fullCanopy, 0.8);
  assert.deepEqual(partial.normals.far, [0.05, 0.35, 0.60]);
});

test('bad values fail with their full YAML path, even while disabled', () => {
  const cases = [
    [{ sky: { shares: 0.1 } }, /stylizedSurface\.vegetationResponse\.sky\.shares is not a known key/],
    [{ colour: {} }, /vegetationResponse\.colour is not a known key/],
    [{ features: { V10: true } }, /features\.V10 is not a known effect/],
    [{ features: { V01: 1 } }, /features\.V01 must be true or false/],
    [{ sky: { share: Number.NaN } }, /sky\.share must be a finite number/],
    [{ sky: { share: 1.2 } }, /sky\.share must be within \[0, 1\]/],
    [{ optics: { young: 1.6 } }, /optics\.young must be within \[0, 1\.5\]/],
    [{ gaps: { branchHz: 0 } }, /gaps\.branchHz must be positive/],
    [{ sky: { minCanopy: 0.8, fullCanopy: 0.8 } }, /sky\.fullCanopy must exceed minCanopy/],
    [{ gaps: { minSunY: 0.4 } }, /gaps\.fullSunY must exceed minSunY/],
    [{ history: { fastPixels: 0.5 } }, /history\.fastPixels must exceed slowPixels/],
    [{ normals: { midMetres: 60 } }, /normals\.farMetres must be above midMetres/],
    [{ normals: { near: [0.5, 0.5, 0.1] } }, /normals\.near must sum to 1/],
    [{ normals: { far: [1.2, -0.2, 0] } }, /normals\.far\[1\] must be a nonnegative/],
    [{ wind: { edge: 0.2 } }, /wind\.edge must be at least floor/],
    [{ wind: { max: 1.2 } }, /wind\.max must be at least exposed/],
    [{ enabled: 'yes' }, /vegetationResponse\.enabled must be true or false/],
  ];
  for (const [source, pattern] of cases) assert.throws(() => parseVegetationResponseSettings(source), pattern, JSON.stringify(source));
  assert.doesNotThrow(() => parseVegetationResponseSettings({ gaps: { branchMetres: 0, leafMetres: 0 } }), 'gap amplitudes may be zero');
});

test('every selector resolves to exactly its effects, providers never enable another effect', () => {
  const settings = parseVegetationResponseSettings({ enabled: true, features: { V05: true } });
  for (const id of VEGETATION_RESPONSE_IDS) {
    const resolved = resolveVegetationResponse(settings, parseVegetationResponseSelection(id));
    assert.deepEqual(Object.keys(resolved.effects).filter(key => resolved.effects[key]), [id]);
    assert.equal(resolved.activePath, 'vegetation-response');
  }
  const v02 = resolveVegetationResponse(settings, parseVegetationResponseSelection('V02'));
  assert.equal(v02.providers.canopyColourField, true);
  assert.equal(v02.effects.V01, false);
  const p0 = resolveVegetationResponse(settings, parseVegetationResponseSelection('p0'));
  assert.deepEqual(Object.keys(p0.effects).filter(key => p0.effects[key]), ['V01', 'V02', 'V03']);
  const all = resolveVegetationResponse(settings, parseVegetationResponseSelection('all'));
  assert.ok(VEGETATION_RESPONSE_IDS.every(id => all.effects[id]));
  const off = resolveVegetationResponse(settings, parseVegetationResponseSelection('off'));
  assert.equal(off.activePath, 'legacy');
  assert.ok(Object.values(off.providers).every(value => value === false));
  const config = resolveVegetationResponse(settings, null);
  assert.deepEqual(Object.keys(config.effects).filter(key => config.effects[key]), ['V05']);
  assert.equal(config.defaults.V05, true);
  for (const bad of ['', 'V10', 'v01', 'P0', 'V01,V02', 1]) assert.throws(() => parseVegetationResponseSelection(bad), /Invalid vegetationResponse selection/);
});

test('only QA entry points in development may pick an arm', () => {
  assert.equal(at('?qaVisual=1&vegetationResponse=p0').selection.mode, 'p0');
  assert.equal(at('?qaEnvironmentLooks=1&vegetationResponse=V03').selection.mode, 'V03');
  assert.equal(at('?qa=chunk-cross&vegetationResponse=off').selection.mode, 'off');
  assert.equal(at('?vegetationResponse=all').rejected, 'all');
  assert.equal(at('?qaVisual=1&vegetationResponse=all', false).rejected, 'all');
  assert.throws(() => at('?qaVisual=1&vegetationResponse=V11'), /Invalid vegetationResponse selection/);
  const rejected = configureVegetationResponse(disabled, { selector: at('?vegetationResponse=all'), log: quiet });
  assert.equal(rejected.activePath, 'legacy');
  assert.match(rejected.fallbackReason, /ignored outside QA entry points/);
});

test('report names the requested and effective arm, defaults, digest and path', () => {
  const resolved = configureVegetationResponse(configured, { selector: at('?qaVisual=1&vegetationResponse=V04'), log: quiet });
  assert.equal(resolved.requested, 'V04');
  assert.equal(resolved.source, 'qa-selector');
  assert.equal(vegetationResponseEnabled('V04'), true);
  assert.equal(vegetationResponseEnabled('V01'), false);
  assert.equal(vegetationResponseProvider('canopyColourField'), false);
  assert.match(resolved.digest, /^[0-9a-f]{16}$/);
  assert.equal(resolved.defaults.V04, false);
  assert.throws(() => vegetationResponseEnabled('V10'), /Unknown vegetation response effect/);
});

test('lab overrides are absolute, validated as a whole and reset; reconfiguring clears them', () => {
  configureVegetationResponse(configured, { selector: at('?qaVisual=1&vegetationResponse=V01'), log: quiet });
  const share = vegetationResponseUniform('sky.share');
  const near = vegetationResponseUniform('normals.near');
  assert.equal(vegetationResponseUniform('sky.share'), share, 'one uniform per control');
  assert.equal(share.value, 0.14);
  setVegetationResponseOverride({ sky: { share: 0.3 }, normals: { near: [1, 0, 0] } });
  assert.equal(share.value, 0.3);
  assert.deepEqual(near.value.toArray(), [1, 0, 0]);
  assert.equal(vegetationResponseSettings().sky.share, 0.3);
  assert.throws(() => setVegetationResponseOverride({ sky: { minCanopy: 0.9 } }), /vegetation response override\.sky\.fullCanopy/);
  assert.equal(share.value, 0.3, 'a rejected override keeps the previous one');
  assert.throws(() => setVegetationResponseOverride({ features: { V01: true } }), /not a numeric group/);
  setVegetationResponseOverride(null);
  assert.equal(share.value, 0.14);
  setVegetationResponseOverride({ sky: { share: 0.2 } });
  configureVegetationResponse({ ...clone(configured), sky: { ...configured.sky, share: 0.1 } }, { selector: at(''), log: quiet });
  assert.equal(share.value, 0.1, 'world switch drops the override and republishes');
  assert.equal(vegetationResponseState().override, false);
  assert.throws(() => vegetationResponseUniform('sky.missing'), /Unknown vegetation response control/);
});

test('a consumer can only record an enabled effect, and reconfiguring forgets consumers', () => {
  configureVegetationResponse(configured, { selector: at('?qaVisual=1&vegetationResponse=V03'), log: quiet });
  markVegetationResponseConsumer('V03', 'treeFoliage');
  assert.deepEqual(vegetationResponseState().consumers, { V03: ['treeFoliage'] });
  assert.throws(() => markVegetationResponseConsumer('V01', 'terrain'), /while disabled/);
  configureVegetationResponse(configured, { selector: at(''), log: quiet });
  assert.deepEqual(vegetationResponseState().consumers, {});
});

test('every effect flag read in source has a recorded consumer', () => {
  const sources = [];
  const walk = dir => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const next = new URL(`${entry.name}${entry.isDirectory() ? '/' : ''}`, dir);
      if (entry.isDirectory()) walk(next);
      else if (entry.name.endsWith('.js')) sources.push(readFileSync(next, 'utf8'));
    }
  };
  walk(new URL('src/', root));
  const all = sources.join('\n');
  for (const id of VEGETATION_RESPONSE_IDS) {
    if (all.includes(`vegetationResponseEnabled('${id}')`)) {
      assert.ok(all.includes(`markVegetationResponseConsumer('${id}'`), `${id} is read but no graph records a consumer`);
    }
  }
});

test('the editor configuration boundary rejects an invalid block', async () => {
  const { validateEditorConfig } = await import('../../src/config/validateEditorConfig.js');
  const config = yaml.load(configText);
  assert.doesNotThrow(() => validateEditorConfig(clone(config)));
  const broken = clone(config);
  broken.stylizedSurface.vegetationResponse.wind.floor = 0.9;
  assert.throws(() => validateEditorConfig(broken), /stylizedSurface\.vegetationResponse\.wind\.edge must be at least floor/);
});

test('the release fixture changes only the enabled flags', () => {
  const ids = parseVegetationReleaseIds('V03,V01');
  assert.deepEqual(ids, ['V01', 'V03']);
  const released = applyVegetationReleaseIds(disabledText, ids);
  const parsed = parseVegetationResponseSettings(yaml.load(released).stylizedSurface.vegetationResponse);
  assert.equal(parsed.enabled, true);
  assert.deepEqual(VEGETATION_RESPONSE_IDS.filter(id => parsed.features[id]), ['V01', 'V03']);
  assert.equal(released.split('\n').length, disabledText.split('\n').length);
  const changed = released.split('\n').filter((line, index) => line !== disabledText.split('\n')[index]);
  assert.equal(changed.length, 2);
  assert.notEqual(vegetationReleaseDigest(released), vegetationReleaseDigest(disabledText));
  const expected = yaml.load(disabledText).stylizedSurface.vegetationResponse;
  expected.enabled = true; expected.features.V01 = true; expected.features.V03 = true;
  assert.equal(vegetationReleaseDigest(released), vegetationResponseDigest(parseVegetationResponseSettings(expected)));
  for (const bad of ['', 'V01,V01', 'V10', 'V01;V02']) assert.throws(() => parseVegetationReleaseIds(bad), /QA_VEGETATION_RELEASE_IDS/);
});

test('the manifest validates, and broken manifests fail', () => {
  assert.doesNotThrow(() => validateVegetationResponseManifest({ manifest, looks }));
  const breaks = [
    [m => { m.jobs[0].poses.push('no-such-pose'); }, /pose no-such-pose is missing/],
    [m => { m.jobs.push(clone(m.jobs[0])); }, /duplicate job shade/],
    [m => { m.jobs[0].suite = 'audio'; }, /unsupported suite/],
    [m => { m.jobs[0].hours = []; }, /needs hours/],
    [m => { m.jobs[0].poses.push(m.jobs[0].poses[0]); }, /repeats a pose/],
    [m => { m.capture.viewport.width = 1280; }, /1600 x 900/],
    [m => { delete m.thresholds.rows.V05; }, /rows\.V05 is missing/],
    [m => { m.thresholds.performance.gpuP50Ms = -1; }, /gpuP50Ms must be a nonnegative/],
    [m => { m.jobs.find(job => job.suite === 'perf').pattern = ['A1', 'B1', 'A2', 'B2']; }, /ABBA/],
    [m => { m.jobs.find(job => job.fixture).fixture = 'cathedral'; }, /unknown fixture/],
  ];
  for (const [mutate, pattern] of breaks) {
    const copy = clone(manifest);
    mutate(copy);
    assert.throws(() => validateVegetationResponseManifest({ manifest: copy, looks }), pattern);
  }
});

test('the capture plan compares BASE with off first, then off with each arm, without duplicates', () => {
  const captures = planVisualCaptures(manifest, 'visual', ['V01', 'p0']);
  const shade = captures.filter(capture => capture.shot.name === 'core-deciduous-off-12');
  assert.deepEqual(shade.map(capture => `${capture.arm ?? 'base'}@${capture.server}`), ['base@base', 'off@url', 'V01@url', 'p0@url']);
  assert.equal(new Set(captures.map(capture => capture.key)).size, captures.length);
  const perf = planPerfRuns(manifest, { stage: 'p0' });
  assert.equal(perf.length, 5 * 3 * 4);
  assert.deepEqual(perf.slice(0, 4).map(run => run.arm), ['off', 'p0', 'p0', 'off']);
  const release = planPerfRuns(manifest, { release: 'http://127.0.0.1:5272' }).filter(run => run.stage === 'release');
  assert.deepEqual(release.slice(0, 4).map(run => run.server), ['base', 'release', 'release', 'base']);
  assert.ok(release.every(run => run.arm === null), 'release runs carry no feature override');
});

test('the CLI rejects malformed requests before any browser exists', () => {
  const ok = ['--base', 'http://127.0.0.1:5270', '--url', 'http://127.0.0.1:5271', '--suite', 'visual', '--arms', 'V01,p0', '--out', 'tmp/new', '--machine', 'laptop-rtx5050'];
  const never = () => false;
  assert.deepEqual(parseVegetationResponseArgs(ok, { exists: never }).arms, ['V01', 'p0']);
  const rejects = [
    [ok, /already exists/, () => true],
    [[...ok.slice(0, 7), 'V01,V01', '--out', 'x'], /repeats an arm/],
    [[...ok.slice(0, 7), 'off', '--out', 'x'], /Unsupported arm off/],
    [[...ok.slice(0, 5), 'audio', '--arms', 'V01', '--out', 'x'], /--suite must be/],
    [['--base', 'http://127.0.0.1:5270/?q=1', ...ok.slice(2)], /without path or query/],
    [['--base', 'http://127.0.0.1:5271', ...ok.slice(2)], /different servers/],
    [['--validate-only', '--suite', 'visual'], /takes no other arguments/],
    [['--base', 'http://a.test', '--url', 'http://b.test', '--suite', 'perf', '--out', 'x'], /needs --release/],
    [['--base', 'http://a.test', '--url', 'http://b.test', '--suite', 'perf', '--stage', 'p1', '--out', 'x'], /--stage must be/],
    [ok.slice(0, 10), /--machine is required/],
  ];
  for (const [argv, pattern, exists = never] of rejects) assert.throws(() => parseVegetationResponseArgs(argv, { exists }), pattern);
});

test('runner arms ride on the page navigation and keep its parameters', () => {
  assert.equal(withVegetationResponse('http://127.0.0.1:5271/?qaVisual=1', 'p0'), 'http://127.0.0.1:5271/?qaVisual=1&vegetationResponse=p0');
  assert.equal(withVegetationResponse('http://127.0.0.1:5271/?qaVisual=1', null), 'http://127.0.0.1:5271/?qaVisual=1');
  assert.throws(() => withVegetationResponse('http://127.0.0.1:5271/', 'V12'), /Invalid vegetationResponse selection/);
});

test('--validate-only passes without a browser, server or renderer', () => {
  const result = spawnSync(process.execPath, ['scripts/run-vegetation-response-qa.mjs', '--validate-only'], { cwd: root, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  const report = JSON.parse(result.stdout);
  assert.equal(report.status, 'VALID');
  assert.ok(report.negativeControls >= report.syntheticReports * 4);
});

import { adapterProblem, findAcceptanceMachine, validateAcceptanceMachines } from '../../scripts/lib/vegetation-response/machines.mjs';
import { loadVegetationResponseManifest as loadManifestForMachines } from '../../scripts/lib/vegetation-response/manifest.mjs';

test('acceptance covers every listed machine, and a run must prove it used that machine\'s GPU', async () => {
  const { manifest } = await loadManifestForMachines(new URL('../../', import.meta.url));
  const ids = validateAcceptanceMachines(manifest.acceptance).map(machine => machine.id);
  assert.deepEqual(ids, ['desktop-rtx4080', 'laptop-rtx5050']);
  const laptop = findAcceptanceMachine(manifest, 'laptop-rtx5050');
  assert.equal(adapterProblem(laptop, { vendor: 'nvidia', architecture: 'blackwell', fallback: false }), null);
  assert.match(adapterProblem(laptop, { vendor: 'intel', architecture: 'gen-12lp' }), /not laptop-rtx5050/, 'the integrated GPU is not the laptop');
  assert.match(adapterProblem(laptop, { vendor: 'nvidia', architecture: 'blackwell', fallback: true }), /fallback/);
  assert.match(adapterProblem(laptop, null), /no WebGPU adapter/);
  assert.throws(() => findAcceptanceMachine(manifest, 'phone'), /not an acceptance machine/);
  assert.throws(() => validateAcceptanceMachines({ machines: [] }), /acceptance.machines is missing/);
  assert.throws(() => validateAcceptanceMachines({ machines: [{ id: 'a', gpu: 'x', adapter: { vendor: 'nvidia' } }] }), /adapter.architecture/);
});

test('a +-joined selector picks exactly that set, in id order, and rejects unknown or repeated ids', () => {
  const selection = parseVegetationResponseSelection('V09+V02+V03');
  assert.deepEqual([...selection.ids], ['V02', 'V03', 'V09']);
  assert.equal(selection.mode, 'V02+V03+V09');
  assert.throws(() => parseVegetationResponseSelection('V02+V99'), /Invalid vegetationResponse set/);
  assert.throws(() => parseVegetationResponseSelection('V02+V02'), /Invalid vegetationResponse set/);
});
