import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_HLOD_CONFIG,
  HlodHorizonCuller,
  HlodProxyCoordinator,
  resolveWorldPartitionConfig,
  validateWorldPartitionConfig,
} from '../src/world-partition/index.js';

test('HlodProxyCoordinator enforces zero-hole two-phase handoff across hierarchical L2 -> L1 -> detail nodes', () => {
  const events = [];
  const coordinator = new HlodProxyCoordinator({
    onProxyVisibilityChange: (id, visible) => events.push([id, visible]),
  });

  coordinator.registerProxyNode('settlement:18:district:0,0', {
    children: ['building-tier:0,0:near', 'building-tier:0,0:far'],
    domain: 'settlements',
    proxyReady: true,
    wantedByLod: false,
  });
  coordinator.registerProxyNode('settlement:18:district:1,0', {
    children: ['building-tier:1,0:near'],
    domain: 'settlements',
    proxyReady: true,
    wantedByLod: true,
  });
  coordinator.registerProxyNode('settlement:18:skyline', {
    children: ['settlement:18:district:0,0', 'settlement:18:district:1,0'],
    domain: 'settlements',
    proxyReady: true,
    wantedByLod: true,
  });

  // At macro range (skyline wantedByLod = true), L2 skyline is visible and suppresses L1 districts so they do not double-draw.
  assert.equal(coordinator.isNodeProxyVisible('settlement:18:skyline'), true);
  assert.equal(coordinator.isNodeProxyVisible('settlement:18:district:0,0'), false);
  assert.equal(coordinator.isNodeProxyVisible('settlement:18:district:1,0'), false);
  assert.equal(coordinator.verifyNoHoles(), true);

  // Approaching town: skyline hands off to L1 districts (both L1 districts already cover their zones via L1 proxy).
  coordinator.setProxyWanted('settlement:18:skyline', false);
  assert.equal(coordinator.isNodeProxyVisible('settlement:18:skyline'), false);
  assert.equal(coordinator.isNodeProxyVisible('settlement:18:district:0,0'), true);
  assert.equal(coordinator.isNodeProxyVisible('settlement:18:district:1,0'), true);
  assert.equal(coordinator.verifyNoHoles(), true);

  // Partial detail ready in district 0,0 keeps L1 district proxy visible until ALL children reach GPU_READY.
  coordinator.onChildGpuReady('building-tier:0,0:near');
  assert.equal(coordinator.isNodeProxyVisible('settlement:18:district:0,0'), true);
  assert.equal(coordinator.verifyNoHoles(), true);

  // Second child reaches GPU_READY -> atomic flip hides district 0,0 proxy while district 1,0 stays on proxy.
  coordinator.onChildGpuReady('building-tier:0,0:far');
  assert.equal(coordinator.isNodeProxyVisible('settlement:18:district:0,0'), false);
  assert.equal(coordinator.isNodeProxyVisible('settlement:18:district:1,0'), true);
  assert.equal(coordinator.verifyNoHoles(), true);

  // Failure or eviction restores district 0,0 proxy synchronously BEFORE child retirement.
  coordinator.onChildFailed('building-tier:0,0:far');
  assert.equal(coordinator.isNodeProxyVisible('settlement:18:district:0,0'), true);
  assert.equal(coordinator.verifyNoHoles(), true);

  // Intentional ridge occlusion hides render mesh without counting as a coverage hole.
  coordinator.setProxyOccluded('settlement:18:district:1,0', true);
  assert.equal(coordinator.isNodeProxyVisible('settlement:18:district:1,0'), false);
  assert.equal(coordinator.verifyNoHoles(), true);
  assert.equal(coordinator.getStats().nodesOccluded, 1);
  assert.ok(events.length > 0);
});

test('WorldPartitionConfig resolves and validates worldPartition.hlod settings', () => {
  const resolved = resolveWorldPartitionConfig({});
  assert.equal(resolved.hlod.enabled, DEFAULT_HLOD_CONFIG.enabled);
  assert.equal(resolved.hlod.settlements.maxScreenErrorPixels, 3.5);
  assert.doesNotThrow(() => validateWorldPartitionConfig(resolved));

  assert.throws(() => validateWorldPartitionConfig({
    ...resolved,
    hlod: { ...resolved.hlod, hysteresisRatio: 1.2 },
  }));
  assert.throws(() => validateWorldPartitionConfig({
    ...resolved,
    hlod: {
      ...resolved.hlod,
      canopy: { ...resolved.hlod.canopy, minRadiusMeters: 1200, maxRadiusMeters: 640 },
    },
  }));
});

test('HlodHorizonCuller conservatively hides clusters behind a high ridge and never hides exposed peaks', () => {
  // High east-west ridge along z = 0 (height 320 m for |z| <= 160 m, flat valley 10 m elsewhere).
  const sampleHeight = (_x, z) => (Math.abs(z) <= 160 ? 320 : 10);
  const culler = new HlodHorizonCuller({
    sampleHeight,
    minDistanceMeters: 400,
    radiusMeters: 2048,
    spacingMeters: 32,
    reliefMarginMeters: 4,
  });

  // Before pyramid finishes building, never cull (safe default = visible).
  const hiddenTownBox = { minX: -48, maxX: 48, minY: 10, maxY: 38, minZ: 800, maxZ: 896 };
  assert.equal(culler.isBoxOccluded('town:behind', hiddenTownBox, { x: 0, y: 14, z: -800 }), false);

  assert.equal(culler.buildNow({ x: 0, z: 0 }), true);

  // Camera at z = -800 (y = 14 m) looking across the 320 m ridge at a 38 m town at z = +800..896 -> provably hidden!
  assert.equal(culler.isBoxOccluded('town:behind', hiddenTownBox, { x: 0, y: 14, z: -800 }), true);
  // Second query in the same 8 m camera cell hits the O(1) memo cache.
  assert.equal(culler.isBoxOccluded('town:behind', hiddenTownBox, { x: 2, y: 14.5, z: -799 }), true);
  assert.equal(culler.stats.cacheHits, 1);

  // A towering 800 m peak rising above the sightline over the 320 m ridge -> NOT occluded.
  const tallSpireBox = { minX: -20, maxX: 20, minY: 10, maxY: 800, minZ: 820, maxZ: 880 };
  assert.equal(culler.isBoxOccluded('spire:tall', tallSpireBox, { x: 0, y: 14, z: -800 }), false);

  // A town on the camera's side of the ridge (z = -250..-200, within minDistanceMeters) -> NOT occluded.
  const nearTownBox = { minX: -30, maxX: 30, minY: 10, maxY: 30, minZ: -350, maxZ: -300 };
  assert.equal(culler.isBoxOccluded('town:near', nearTownBox, { x: 0, y: 14, z: -800 }), false);
});

test('HlodHorizonCuller respects shouldYield before sampling and slices at cell granularity', () => {
  let samples = 0;
  const culler = new HlodHorizonCuller({
    sampleHeight: () => { samples += 1; return 10; },
    radiusMeters: 512,
    spacingMeters: 32,
  });

  // When the frame already has no deferred budget, advance() does zero height samples.
  assert.equal(culler.advance({ x: 0, z: 0 }, () => true), false);
  assert.equal(samples, 0);

  // When shouldYield flips true after 1 check, advance() stops after a small cell slice (4 cells = 20 samples),
  // rather than sampling an entire row.
  let yieldChecks = 0;
  assert.equal(culler.advance({ x: 0, z: 0 }, () => (++yieldChecks > 1), { maxSliceMs: Number.POSITIVE_INFINITY }), false);
  assert.equal(samples, 20);
  assert.ok(culler.buildJob && culler.buildJob.nextIndex === 4);

  // Subsequent buildNow finishes cleanly from the paused cell index.
  assert.equal(culler.buildNow({ x: 0, z: 0 }), true);
  assert.equal(culler.buildJob, null);
});

test('HlodHorizonCuller stays visible after a terrain edit and re-tests a proxy whose box changed', () => {
  let revision = 0;
  const culler = new HlodHorizonCuller({
    sampleHeight: (_x, z) => (Math.abs(z) <= 160 ? 320 : 10),
    getRevision: () => revision,
    minDistanceMeters: 400,
    radiusMeters: 2048,
  });
  culler.buildNow({ x: 0, z: 0 });
  const camera = { x: 0, y: 14, z: -800 };
  const town = { minX: -48, maxX: 48, minY: 10, maxY: 38, minZ: 800, maxZ: 896 };
  assert.equal(culler.isBoxOccluded('town', town, camera), true);

  // Same key, now a tower over the ridge: the cached "hidden" must not be reused.
  assert.equal(culler.isBoxOccluded('town', { ...town, maxY: 800 }, camera), false);

  // An edit may have removed the ridge; the old pyramid no longer proves anything.
  revision = 1;
  assert.equal(culler.isBoxOccluded('town', town, camera), false);
  culler.buildNow({ x: 0, z: 0 });
  assert.equal(culler.isBoxOccluded('town', town, camera), true);
});

test('HlodProxyCoordinator un-suppresses child proxies when their parent unregisters', () => {
  const coordinator = new HlodProxyCoordinator();
  const seen = new Map();
  coordinator.registerProxyNode('L1', { onVisibilityChange: (id, visible) => seen.set(id, visible) });
  coordinator.registerProxyNode('L2', { children: ['L1'], wantedByLod: true });
  assert.equal(coordinator.isNodeProxyVisible('L1'), false, 'L2 draws instead of L1');
  coordinator.unregisterProxyNode('L2');
  assert.equal(coordinator.isNodeProxyVisible('L1'), true);
  assert.equal(seen.get('L1'), true);
});
