// P7 tests (docs/plans/visual-realism/07-relief-reflections-2026-12-20.md, P7, and the
// P5–P7 vectors of 12-examples-2026-12-20.md).
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  averageLightPoints, blendPortal, captureCentre, captureHeight, expandRoomBounds, lightRatio, mixScreenSpace,
  portalWeight, projectArchetype, projectReflection, smoothRatio,
} from '../../src/render/realism/reflections/roomProjection.js';
import {
  LiveRoomCapture, RAW_CUBE_BYTES, archetypeRole, canonicalRoom, reflectionSource,
} from '../../src/render/realism/reflections/roomCaptures.js';

const near = (a, b, e = 1e-12, m = '') => assert.ok(Math.abs(a - b) <= e, `${m} ${a} ≈ ${b}`);
const nearAll = (a, b, e = 1e-12) => a.forEach((v, i) => near(v, b[i], e));
const room = { min: [-2, -1, -3], max: [2, 1, 3] };

test('slab oracle: worked vector, centred capture, off-centre capture and rejection', () => {
  nearAll(projectReflection([1, 0, 0], [0, 0, 1], [0, 0, 0], room), [1, 0, 3].map(c => c / Math.sqrt(10)));
  nearAll(projectReflection([1, 0, 0], [0, 0, 1], [1, 0, 0], room), [0, 0, 1]);
  assert.equal(projectReflection([3, 0, 0], [0, 0, 1], [0, 0, 0], room), null);
});

test('axial, parallel and rotated rays; the boundary; zero-length falls back to R', () => {
  nearAll(projectReflection([0, 0, 0], [1, 0, 0], [0, 0, 0], room), [1, 0, 0]);
  const rotated = [1, 1, 1].map(c => c / Math.sqrt(3));
  const d = projectReflection([0.5, 0, 0.5], rotated, [0, 0, 0], room);
  near(Math.hypot(...d), 1);
  // A parallel component inside the slab does not reject; the hit lies on the y face.
  nearAll(projectReflection([0, 0, 0], [0, 1, 0], [0, 0, 0], room), [0, 1, 0]);
  assert.ok(projectReflection([2, 0, 0], [1, 0, 0], [0, 0, 0], room), 'on the boundary still projects');
  nearAll(projectReflection([2, 0, 0], [1, 0, 0], [2, 0, 0], room), [1, 0, 0], 1e-12);
  const padded = expandRoomBounds(room);
  nearAll(padded.min, [-2.02, -1.02, -3.02]);
});

test('archetype remap scales the ray by the extent ratio', () => {
  const small = { min: [0, 0, 0], max: [2, 2, 2] };
  const source = { min: [0, 0, 0], max: [4, 2, 2], capture: [2, 1, 1] };
  const d = projectArchetype([1, 1, 1], [1, 0, 0], small, source);
  nearAll(d, [1, 0, 0]);
  const diagonal = projectArchetype([1, 1, 1], [Math.SQRT1_2, 0, Math.SQRT1_2], small, source);
  assert.ok(diagonal[0] > diagonal[2], 'the wider source stretches the X component');
});

test('light ratio clamps and smooths; doorway portal weight; SSR trusted share', () => {
  assert.equal(lightRatio([1, 1, 1], [0, 0, 0]), 2);
  assert.equal(lightRatio([0.01, 0.01, 0.01], [1, 1, 1]), 0.25);
  assert.equal(lightRatio(null, [1, 1, 1]), null, 'missing averages keep the existing response');
  near(smoothRatio(1, 2, 0.35), 2 - Math.exp(-1));
  near(portalWeight({ visibleSamples: 6, distanceM: 0.1 }), 2 / 3);
  assert.equal(portalWeight({ visibleSamples: 6, distanceM: 1.5 }), 0);
  assert.equal(portalWeight({ visibleSamples: 9, distanceM: 0.01, closed: true }), 0, 'a closed aperture contributes zero even 1 cm away');
  assert.equal(portalWeight({ visibleSamples: 9, distanceM: 0.3, outwardHitInAperture: false }), 0, 'doorway behind a solid');
  nearAll(blendPortal([1, 1, 1], [0, 0, 0], 0.25), [0.75, 0.75, 0.75]);
  nearAll(mixScreenSpace([1, 1, 1], [3, 3, 3], 0.5), [2, 2, 2]);
  nearAll(mixScreenSpace([1, 1, 1], [3, 3, 3], 0.9, false), [1, 1, 1], 0);
  assert.equal(averageLightPoints({ min: [0, 0, 0], max: [4, 3, 4] }, 1.5).length, 5);
});

test('capture placement: height, floor centre and the nearest free .25 m cell', () => {
  assert.equal(captureHeight(4), 1.5);
  near(captureHeight(2), 1.1);
  const box = { min: [0, 0, 0], max: [4, 3, 4] };
  assert.deepEqual(captureCentre(box, () => true), [2, 2]);
  const c = captureCentre(box, (x, z) => Math.hypot(x - 2, z - 2) > 0.4);
  assert.ok(Math.hypot(c[0] - 2, c[1] - 2) > 0.4 && Math.hypot(c[0] - 2, c[1] - 2) < 0.7);
  assert.equal(captureCentre(box, () => false), null, 'no free cell retains the old response');
});

test('archetype roles and the canonical room', () => {
  assert.equal(archetypeRole({ subterranean: true, timberAreaFraction: 0.9 }), 'underground');
  assert.equal(archetypeRole({ timberAreaFraction: 0.6 }), 'timber');
  assert.equal(archetypeRole({ timberAreaFraction: 0.5 }), 'stone');
  const rooms = [
    { key: 'b', role: 'tavern', complete: true, assetValid: true },
    { key: 'a', role: 'tavern', complete: true, assetValid: false },
    { key: 'c', role: 'tavern', complete: true, assetValid: true },
  ];
  assert.equal(canonicalRoom(rooms, 'tavern').key, 'b');
  const archetypes = new Map([['stone', { id: 'stone-map' }]]);
  assert.deepEqual(reflectionSource({ id: 'r', role: 'chapel' }, { live: null, archetypes }), { kind: 'archetype', map: { id: 'stone-map' } });
  assert.equal(reflectionSource({ id: 'r', subterranean: true }, { live: null, archetypes }), null);
  assert.equal(RAW_CUBE_BYTES(128), 786432);
});

function faceRenderer() {
  return (roomId, face, revision) => ({ roomId, face, revision, dispose() {} });
}

test('live capture: admission threshold and hold, one face per frame, atomic publication', () => {
  const live = new LiveRoomCapture({ tier: 'desktop', viewportPixels: 2560 * 1440 });
  live.observe('hall', 5000, 0);
  live.observe('hall', 5000, 0.4);
  assert.equal(live.staging, null, 'held for .5 s first');
  live.observe('hall', 5000, 0.5);
  assert.ok(live.staging);
  const render = faceRenderer();
  for (let f = 0; f < 5; f += 1) assert.equal(live.captureNextFace(render), f);
  assert.equal(live.publish(faces => ({ faces })), false, 'five faces are not a set');
  assert.equal(live.liveFor('hall'), null, 'no map before complete publication');
  live.captureNextFace(render);
  assert.equal(live.publish(faces => ({ faces, dispose() {} })), true);
  assert.ok(live.liveFor('hall').complete);
  assert.ok(live.residentCubes <= 2);
  const scaled = new LiveRoomCapture({ tier: 'desktop', viewportPixels: 1280 * 720 });
  near(scaled.threshold, 1024);
  const reduced = new LiveRoomCapture({ tier: 'reduced', viewportPixels: 2560 * 1440 });
  reduced.observe('hall', 1e6, 0);
  reduced.observe('hall', 1e6, 5);
  assert.equal(reduced.staging, null, 'reduced uses archetypes only');
});

test('a stale sixth face is discarded; camera and clock never invalidate', () => {
  const live = new LiveRoomCapture({ tier: 'desktop', viewportPixels: 2560 * 1440 });
  live.observe('forge', 9000, 0);
  live.observe('forge', 9000, 1);
  const render = faceRenderer();
  for (let f = 0; f < 5; f += 1) live.captureNextFace(render);
  const oldRevision = live.staging.revision;
  assert.equal(live.invalidate('forge', 'camera'), false);
  assert.equal(live.invalidate('forge', 'clock'), false);
  assert.equal(live.invalidate('forge', 'emitters'), true);
  // A face rendered for the old revision arrives after the edit.
  live.captureNextFace(() => ({ revision: oldRevision }));
  for (let f = 0; f < 5; f += 1) live.captureNextFace(render);
  assert.equal(live.publish(faces => ({ faces })), false);
  assert.equal(live.liveFor('forge'), null);
  for (let f = 0; f < 6; f += 1) live.captureNextFace(render);
  assert.equal(live.publish(faces => ({ faces })), true);
});

test('release below half the area after 2 s, GPU loss, and ten unload cycles without leaks', () => {
  let disposed = 0;
  const live = new LiveRoomCapture({ tier: 'desktop', viewportPixels: 2560 * 1440 });
  for (let cycle = 0; cycle < 10; cycle += 1) {
    const t0 = cycle * 10;
    live.observe('nave', 8000, t0);
    live.observe('nave', 8000, t0 + 0.5);
    for (let f = 0; f < 6; f += 1) live.captureNextFace(faceRenderer());
    live.publish(() => ({ dispose: () => { disposed += 1; } }));
    live.observe('nave', 1000, t0 + 1);
    live.observe('nave', 1000, t0 + 2.9);
    assert.ok(live.liveFor('nave'), 'held until 2 s below half');
    live.observe('nave', 1000, t0 + 3);
    assert.equal(live.liveFor('nave'), null);
    assert.equal(live.residentCubes, 0);
  }
  assert.equal(disposed, 10);
  live.observe('nave', 8000, 200);
  live.observe('nave', 8000, 201);
  live.deviceLost();
  assert.equal(live.residentCubes, 0);
});
