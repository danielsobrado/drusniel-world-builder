import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createResidentClipCache } from '../src/editor/actors/ResidentClipCache.js';
import { calibrateLocomotionClip } from '../src/editor/character/glb/locomotionCalibration.js';
import { createStandingClip } from '../src/editor/character/glb/standingPose.js';

test('identical fresh rigs derive the same standing clip and retain independent mixer state', () => {
  const rig = new THREE.Group();
  const hips = new THREE.Bone(); hips.name = 'Hips';
  const arm = new THREE.Bone(); arm.name = 'LeftArm';
  rig.add(hips); hips.add(arm);
  const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), 0.4);
  const walk = new THREE.AnimationClip('Walk', 1, [
    new THREE.VectorKeyframeTrack('Hips.position', [0, 1], [0, 0, 0, 0.3, 0, 0.2]),
    new THREE.QuaternionKeyframeTrack('LeftArm.quaternion', [0, 0.5, 1], [0, 0, 0, 1, ...q.toArray(), 0, 0, 0, 1]),
  ]);
  const template = { gltf: { animations: [walk] }, definition: {
    clips: { walk: 'Walk' }, rootMotion: { inPlace: true, nodes: ['Hips'], axes: ['x', 'z'] },
  } };
  const shared = createResidentClipCache({ calibrate: calibrateLocomotionClip, standing: createStandingClip });
  const control = createResidentClipCache({ enabled: false, calibrate: calibrateLocomotionClip, standing: createStandingClip });
  const a = rig.clone(), b = rig.clone(), c = rig.clone();
  const first = shared.get(template, a), second = shared.get(template, b), independent = control.get(template, c);
  assert.equal(first, second);
  assert.deepEqual(first.idle.tracks.map(t => [t.name, [...t.times], [...t.values]]),
    independent.idle.tracks.map(t => [t.name, [...t.times], [...t.values]]));
  const ma = new THREE.AnimationMixer(a), mb = new THREE.AnimationMixer(b), mc = new THREE.AnimationMixer(c);
  const aa = ma.clipAction(first.idle).play(), ab = mb.clipAction(second.idle).play();
  mc.clipAction(independent.idle).play();
  try {
    ma.update(0.5); mb.update(1.5); mc.update(0.5);
    assert.equal(aa.time, 0.5); assert.equal(ab.time, 1.5);
    assert.deepEqual(a.getObjectByName('LeftArm').quaternion.toArray(), c.getObjectByName('LeftArm').quaternion.toArray());
  } finally { ma.uncacheRoot(a); mb.uncacheRoot(b); mc.uncacheRoot(c); }
});
