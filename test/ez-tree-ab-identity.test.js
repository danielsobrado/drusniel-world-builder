import test from 'node:test';
import assert from 'node:assert/strict';
import { compareCaptureIdentity, validatePreviewEvidence } from '../scripts/lib/ez-tree/ab-identity.mjs';
const state = {ready: true, backend: 'webgpu', position: [1,2,3], quaternion: [0,0,0,1], fov: 60,
  biome: 6, animationSeconds: 0, sky: {}, weather: {}, placements: {tree: ['tree:0:0:1'], bush: [], rock: []}, clock: {hour: 12}};
test('comparison rejects pose and placement changes', () => {
  assert.deepEqual(compareCaptureIdentity(state, structuredClone(state)), []);
  assert.ok(compareCaptureIdentity(state, {...state, position: [1,3,3]}).includes('Camera position mismatch.'));
  assert.ok(compareCaptureIdentity(state, {...state, placements: {tree: []}}).includes('placements mismatch.'));
});
test('preview evidence requires compatible control and candidate', () => {
  const a = {mode:'control', impostors:false, mappingSha256:'map', detail:'lod0', configSha256:'a', routes:{}};
  const b = {...a, mode:'candidate', configSha256:'b', manifestSha256:'a'.repeat(64), routes:{asset:'hash'}};
  assert.doesNotThrow(() => validatePreviewEvidence(a,b));
  assert.throws(() => validatePreviewEvidence(a,{...b, impostors:true}));
});
