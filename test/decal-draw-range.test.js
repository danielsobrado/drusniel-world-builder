import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createDecalLayer } from '../src/editor/vfx/render/DecalLayer.js';
import { PerfCounters } from '../src/editor/performance/qa/PerfCounters.js';
import { createVfxLightingUniforms } from '../src/editor/vfx/render/VfxLightingUniforms.js';

test('decal draw range trims inactive edges without changing slot order', () => {
  const scene = new THREE.Scene();
  const atlas = new THREE.Texture();
  const layer = createDecalLayer({ scene, atlas, lighting: createVfxLightingUniforms(), groundHeight: () => 0, slots: 4, trimDrawRange: true, telemetry: true });
  const { geometry } = layer.mesh;
  const perSlot = geometry.index.count / 4;
  const spawn = hold => layer.spawn({ x: 0, z: 0, radius: 1, tile: 0, ramp: 0, tint: [1, 1, 1], fadeIn: 0.1, hold, fadeOut: 0.1, rotation: 0 });
  try {
    PerfCounters.reset();
    layer.update(0);
    assert.equal(layer.mesh.visible, false);
    assert.deepEqual(geometry.drawRange, { start: 0, count: perSlot * 4 });
    spawn(0.1);
    spawn(10);
    spawn(0.1);
    spawn(10);
    layer.update(0.4);
    assert.equal(layer.mesh.visible, true);
    assert.deepEqual(geometry.drawRange, { start: perSlot, count: perSlot * 3 });
    assert.equal(layer.activeCount, 2);
    assert.equal(PerfCounters.get('particleWork.decal.offeredIndices'), perSlot * 3);
    assert.equal(PerfCounters.get('particleWork.decal.controlOfferedIndices'), perSlot * 4);
    spawn(10); // wrap to slot 0; index order is unchanged.
    layer.update(0.1);
    assert.deepEqual(geometry.drawRange, { start: 0, count: perSlot * 4 });
    layer.update(11);
    assert.equal(layer.mesh.visible, false);
    assert.deepEqual(geometry.drawRange, { start: 0, count: perSlot * 4 });
    spawn(10); // reuse slot 1 after all previous decals expired.
    layer.update(0.1);
    assert.deepEqual(geometry.drawRange, { start: perSlot, count: perSlot });
  } finally {
    layer.dispose();
    atlas.dispose();
  }
});

test('decal trimming is opt-in and default submission retains the full index buffer', () => {
  const scene = new THREE.Scene();
  const atlas = new THREE.Texture();
  const layer = createDecalLayer({ scene, atlas, lighting: createVfxLightingUniforms(), groundHeight: () => 0, slots: 4, telemetry: true });
  try {
    PerfCounters.reset();
    layer.spawn({ x: 0, z: 0, radius: 1, tile: 0, ramp: 0, tint: [1, 1, 1], rotation: 0 });
    layer.update(0.1);
    const { geometry } = layer.mesh;
    assert.equal(geometry.drawRange.start, 0);
    assert.equal(geometry.drawRange.count, Infinity);
    assert.equal(PerfCounters.get('particleWork.decal.offeredIndices'), geometry.index.count);
    assert.equal(PerfCounters.get('particleWork.decal.controlOfferedIndices'), geometry.index.count);
  } finally {
    layer.dispose();
    atlas.dispose();
  }
});

test('version-controlled decal positions retain pending edits and do not republish during fades', () => {
  const scene = new THREE.Scene();
  const atlas = new THREE.Texture();
  const layer = createDecalLayer({ scene, atlas, lighting: createVfxLightingUniforms(), groundHeight: () => 0,
    slots: 4, versionUploads: true });
  const position = layer.mesh.geometry.getAttribute('position');
  const slotSize = position.array.length / 4;
  const spawn = () => layer.spawn({ x: 0, z: 0, radius: 1, tile: 0, ramp: 0, tint: [1, 1, 1],
    fadeIn: 0.1, hold: 1, fadeOut: 0.1, rotation: 0 });
  try {
    assert.equal(position.usage, THREE.StreamDrawUsage);
    assert.deepEqual(position.updateRanges, [{ start: 0, count: slotSize * 4 }]);
    position.clearUpdateRanges();
    spawn();
    spawn();
    assert.deepEqual(position.updateRanges, [{ start: 0, count: slotSize * 2 }]);
    const version = position.version;
    layer.update(0.2);
    layer.update(0.2);
    assert.equal(position.version, version);
    position.clearUpdateRanges();
    layer.shiftOrigin(1, 2);
    assert.deepEqual(position.updateRanges, [{ start: 0, count: slotSize * 2 }]);
    position.clearUpdateRanges();
    layer.update(2);
    assert.equal(layer.mesh.visible, false);
    assert.deepEqual(position.updateRanges, [{ start: 0, count: slotSize * 2 }]);
    spawn();
    assert.deepEqual(position.updateRanges, [{ start: 0, count: slotSize * 3 }]);
  } finally {
    layer.dispose();
    atlas.dispose();
  }
});
