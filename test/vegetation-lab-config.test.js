import test from 'node:test';
import assert from 'node:assert/strict';
import { validateSweep, validateVariant, resolveLabPose, resolveLabSite } from '../scripts/lib/vegetation-lab-config.mjs';

const config = () => ({ schemaVersion: 1, viewport: { width: 1280, height: 720 },
  lighting: { preset: 'highfield', hour: 12, weather: 'off' }, framesPerVariant: 8, timeoutMs: 30000, maxVariants: 4,
  variants: [{ id: 'bright', parameters: { sharedFill: 1.25 } }] });

test('valid sweep preserves bounded explicit variants', () => {
  assert.deepEqual(validateSweep(config()).variants, config().variants);
});
test('rejects unsafe names, reserved IDs, unknown and out-of-range parameters', () => {
  for (const variant of [
    { id: '../x', parameters: {} }, { id: 'baseline', parameters: {} },
    { id: 'x', parameters: { unknown: 1 } }, { id: 'x', parameters: { transmission: NaN } },
    { id: 'x', parameters: { sharedFill: 3 } },
  ]) assert.throws(() => validateVariant(variant));
  assert.throws(() => validateVariant({ id: 'x', parameters: {} }, new Set(['x'])));
});
test('rejects incompatible lighting and duplicate variants', () => {
  const wet = config(); wet.lighting.weather = 'rain'; assert.throws(() => validateSweep(wet));
  const duplicate = config(); duplicate.variants.push(duplicate.variants[0]); assert.throws(() => validateSweep(duplicate));
});
test('pose is exact and never silently substituted', () => {
  const pose = { id: 'crown-mid', x: 1, z: 2, yaw: 0, pitch: 0.3, mode: 'player' };
  const manifest = { schemaVersion: 1, poses: [pose] };
  assert.equal(resolveLabPose(manifest, 'crown-mid'), pose);
  assert.throws(() => resolveLabPose(manifest, 'missing'));
  assert.throws(() => resolveLabPose({ ...manifest, poses: [pose, pose] }, 'crown-mid'));
});


test('fixed biome sites reuse existing camera and reject unresolved discovery', () => {
  const camera = { x: 1, z: 2, yaw: 0, pitch: 0, mode: 'player' };
  const catalog = { schemaVersion: 1, worlds: { procedural: { seed: 918273 } },
    locations: { B05: { world: 'procedural', tileId: 9, cameras: { C01: camera } },
      B07: { world: 'procedural', findBiome: true, cameras: { C01: camera } } } };
  const site = resolveLabSite(catalog, 'B05/C01');
  assert.equal(site.pose.x, camera.x);
  assert.equal(site.expectedBiome, 9);
  assert.equal(site.seed, 918273);
  assert.throws(() => resolveLabSite(catalog, 'B07/C01'));
  assert.throws(() => resolveLabSite(catalog, 'B99/C01'));
});

test('baseline calibration is bounded and reserves repeat IDs', () => {
  assert.equal(validateSweep(config()).baselineRepeats, 3);
  assert.throws(() => validateSweep({...config(), baselineRepeats: 2}));
  assert.throws(() => validateSweep({...config(), baselineRepeats: 11}));
  assert.throws(() => validateVariant({id:'baseline-repeat-1',parameters:{}}));
});

test('optional CPU candidate cache has bounded disk and entry budgets', () => {
  assert.deepEqual(validateSweep(config()).candidateCache,{maxEntries:256,maxBytes:33554432});
  assert.throws(() => validateSweep({...config(),candidateCache:{maxEntries:0,maxBytes:4096}}));
  assert.throws(() => validateSweep({...config(),candidateCache:{maxEntries:2,maxBytes:1}}));
  assert.throws(() => validateSweep({...config(),candidateCache:{maxEntries:626,maxBytes:4096}}));
  assert.deepEqual(validateSweep({...config(),candidateCache:{maxEntries:4,maxBytes:4096}}).candidateCache,
    {maxEntries:4,maxBytes:4096});
});

test('cross-revision reuse requires an explicit boolean setting', () => {
  const candidateCache = {maxEntries:4,maxBytes:4096,reuseShaderRevisions:true};
  assert.deepEqual(validateSweep({...config(),candidateCache}).candidateCache,candidateCache);
  assert.throws(() => validateSweep({...config(),candidateCache:{...candidateCache,reuseShaderRevisions:'true'}}));
});

test('terrain material cache has independent bounded budgets', () => {
  assert.deepEqual(validateSweep(config()).terrainBakeCache,{maxEntries:128,maxBytes:67108864});
  assert.throws(()=>validateSweep({...config(),terrainBakeCache:{maxEntries:0,maxBytes:4096}}));
  assert.throws(()=>validateSweep({...config(),terrainBakeCache:{maxEntries:2,maxBytes:134217729}}));
});

test('placement cache has independent bounded budgets', () => {
  assert.deepEqual(validateSweep(config()).placementCache,{maxEntries:128,maxBytes:67108864});
  assert.throws(()=>validateSweep({...config(),placementCache:{maxEntries:0,maxBytes:4096}}));
  assert.throws(()=>validateSweep({...config(),placementCache:{maxEntries:2,maxBytes:134217729}}));
});

test('surface cache budgets are independently bounded', () => {
  assert.deepEqual(validateSweep(config()).surfaceCache,{
    canopy:{maxEntries:32,maxBytes:33554432},wsc:{maxEntries:8,maxBytes:67108864}});
  assert.throws(()=>validateSweep({...config(),surfaceCache:{canopy:{maxEntries:1,maxBytes:4096}}}));
});

test('render-frame capture is explicit and defaults to compositor',()=>{
  assert.equal(validateSweep(config()).captureMode,'compositor');
  assert.equal(validateSweep({...config(),captureMode:'render-frame'}).captureMode,'render-frame');
  assert.throws(()=>validateSweep({...config(),captureMode:'unknown'}));
});

test('calibration sweep accepts absolute values and rejects filename collisions',()=>{
  assert.deepEqual(validateVariant({id:'pigment',parameters:{canopyExposure:3.2,canopyPigment:0.35}}).parameters,{canopyExposure:3.2,canopyPigment:0.35});
  assert.throws(()=>validateVariant({id:'pigment-diff',parameters:{}}));
  assert.throws(()=>validateVariant({id:'bad',parameters:JSON.parse('{"__proto__":1}')}));
  assert.throws(()=>validateVariant({id:'bad',parameters:{canopyPigment:2}}));
});

test('structural graph variants are explicit and bounded',()=> {
  assert.deepEqual(validateVariant({id:'structural',graphMode:'no-wrap-rim',parameters:{}}),
    {id:'structural',graphMode:'no-wrap-rim',parameters:{}});
  assert.throws(()=>validateVariant({id:'unsafe',graphMode:'unknown',parameters:{}}));
});

test('a sweep without a named preset lets the hour drive the sun', () => {
  const sweep = { schemaVersion: 1, viewport: { width: 1280, height: 720 },
    lighting: { preset: null, hour: 18.5, weather: 'off' }, framesPerVariant: 8, timeoutMs: 30000, maxVariants: 4,
    variants: [{ id: 'x', parameters: { sharedFill: 1.1 } }] };
  assert.equal(validateSweep(sweep).lighting.preset, null);
  assert.throws(() => validateSweep({ ...sweep, lighting: { ...sweep.lighting, preset: 3 } }));
});
