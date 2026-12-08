import assert from 'node:assert/strict';
import test from 'node:test';
import {
  clampLodToRadii,
  projectedPixelHeight,
  projectedScreenErrorPixels,
  selectProjectedLod,
  updateLodTransition,
  wantsHlodProxyByScreenError,
} from '../src/editor/stylized/lod/projectedLod.js';

const thresholds = {
  nearPixels: 32,
  proxyPixels: 8,
  impostorPixels: 2,
  clusterPixels: 0.45,
};

function ditherVisible(representation, threshold) {
  const oriented = representation.ditherDirection < 0 ? 1 - threshold : threshold;
  return oriented <= representation.fade;
}

test('clusterPixels 0 disables the aggregate canopy band instead of matching everything', () => {
  // `pixels >= 0` is true for every tree, so a naive threshold read would turn the
  // whole world into cluster blobs — the band has to drop out entirely.
  const off = { ...thresholds, clusterPixels: 0 };
  assert.equal(selectProjectedLod({ pixels: 1, ...off }), 'culled');
  assert.equal(selectProjectedLod({ pixels: 0, ...off }), 'culled');
  assert.equal(selectProjectedLod({ pixels: 3, ...off }), 'impostor');
  // Still reachable when configured on.
  assert.equal(selectProjectedLod({ pixels: 1, ...thresholds }), 'cluster');
});

test('collapsing clusterRadius onto impostorRadius culls instead of demoting to cluster', () => {
  const radii = {
    meshRadius: 1, proxyRadius: 3, impostorRadius: 5, clusterRadius: 5,
  };
  // Every path that would otherwise fall through to 'cluster' now culls.
  assert.equal(clampLodToRadii({ band: 'impostor', chunkDistance: 6, ...radii }), 'culled');
  assert.equal(clampLodToRadii({ band: 'near', chunkDistance: 7, ...radii }), 'culled');
  assert.equal(clampLodToRadii({ band: 'proxy', chunkDistance: 6, ...radii }), 'culled');
  // Inside the impostor range nothing changes.
  assert.equal(clampLodToRadii({ band: 'near', chunkDistance: 4, ...radii }), 'impostor');
});

test('orthographic projected size responds to zoom', () => {
  const camera = { isOrthographicCamera: true, top: 90, bottom: -90, zoom: 1 };
  const normal = projectedPixelHeight({ camera, worldPosition: {}, worldHeight: 10, viewportHeight: 900 });
  camera.zoom = 2;
  const zoomed = projectedPixelHeight({ camera, worldPosition: {}, worldHeight: 10, viewportHeight: 900 });
  assert.equal(normal, 50);
  assert.equal(zoomed, 100);
});

test('perspective projected size responds to zoom', () => {
  const camera = {
    isOrthographicCamera: false,
    fov: 60,
    zoom: 1,
    position: { x: 0, y: 0, z: 0 },
  };
  const normal = projectedPixelHeight({
    camera,
    worldPosition: { x: 0, y: 0, z: 10 },
    worldHeight: 5,
    viewportHeight: 1000,
  });
  camera.zoom = 2;
  const zoomed = projectedPixelHeight({
    camera,
    worldPosition: { x: 0, y: 0, z: 10 },
    worldHeight: 5,
    viewportHeight: 1000,
  });
  assert.ok(Math.abs(zoomed - normal * 2) < 1e-9);
});

test('perspective projected size falls with distance', () => {
  const camera = {
    isOrthographicCamera: false,
    fov: 60,
    position: { x: 0, y: 0, z: 0 },
  };
  const near = projectedPixelHeight({ camera, worldPosition: { x: 0, y: 0, z: 10 }, worldHeight: 5, viewportHeight: 1000 });
  const far = projectedPixelHeight({ camera, worldPosition: { x: 0, y: 0, z: 100 }, worldHeight: 5, viewportHeight: 1000 });
  assert.ok(near > far * 9.9);
});

test('LOD hysteresis prevents immediate boundary oscillation', () => {
  assert.equal(selectProjectedLod({ pixels: 31, previous: 'near', hysteresisRatio: 0.15, ...thresholds }), 'near');
  assert.equal(selectProjectedLod({ pixels: 26, previous: 'near', hysteresisRatio: 0.15, ...thresholds }), 'proxy');
  assert.equal(selectProjectedLod({ pixels: 2.1, previous: 'proxy', hysteresisRatio: 0.15, ...thresholds }), 'impostor');
});

test('LOD radii cap expensive representations', () => {
  const radii = { meshRadius: 1, proxyRadius: 3, impostorRadius: 5, clusterRadius: 8 };
  assert.equal(clampLodToRadii({ band: 'near', chunkDistance: 2, ...radii }), 'proxy');
  assert.equal(clampLodToRadii({ band: 'proxy', chunkDistance: 4, ...radii }), 'impostor');
  assert.equal(clampLodToRadii({ band: 'impostor', chunkDistance: 6, ...radii }), 'cluster');
  assert.equal(clampLodToRadii({ band: 'cluster', chunkDistance: 9, ...radii }), 'culled');
});

test('LOD transitions draw both representations until complete', () => {
  const initial = updateLodTransition({ state: null, target: 'near', timestamp: 0, durationMs: 300 });
  const settled = updateLodTransition({ state: initial, target: 'near', timestamp: 400, durationMs: 300 });
  const started = updateLodTransition({ state: settled, target: 'proxy', timestamp: 500, durationMs: 300 });
  const halfway = updateLodTransition({ state: started, target: 'proxy', timestamp: 650, durationMs: 300 });
  assert.equal(halfway.representations.length, 2);
  assert.equal(halfway.representations[0].band, 'near');
  assert.equal(halfway.representations[0].ditherDirection, -1);
  assert.equal(halfway.representations[1].band, 'proxy');
  assert.equal(halfway.representations[1].ditherDirection, 1);
  const done = updateLodTransition({ state: halfway, target: 'proxy', timestamp: 850, durationMs: 300 });
  assert.deepEqual(done.representations, [{
    band: 'proxy',
    fade: 1,
    ditherDirection: 1,
  }]);
});

test('incoming and outgoing masks are complementary throughout a transition', () => {
  const initial = updateLodTransition({ state: null, target: 'near', timestamp: 0, durationMs: 400 });
  const settled = updateLodTransition({ state: initial, target: 'near', timestamp: 500, durationMs: 400 });
  const started = updateLodTransition({ state: settled, target: 'proxy', timestamp: 600, durationMs: 400 });
  const quarter = updateLodTransition({ state: started, target: 'proxy', timestamp: 700, durationMs: 400 });
  const [outgoing, incoming] = quarter.representations;

  assert.equal(outgoing.fade, 0.75);
  assert.equal(incoming.fade, 0.25);
  for (const threshold of [0.05, 0.15, 0.35, 0.55, 0.75, 0.95]) {
    const coverage = Number(ditherVisible(outgoing, threshold))
      + Number(ditherVisible(incoming, threshold));
    assert.equal(coverage, 1, `threshold ${threshold} must be covered exactly once`);
  }
});

test('newly resident LOD bands fade in from culled', () => {
  const state = updateLodTransition({
    state: null,
    target: 'cluster',
    timestamp: 100,
    durationMs: 300,
  });
  assert.equal(state.complete, false);
  assert.deepEqual(state.representations, [
    { band: 'culled', fade: 1, ditherDirection: -1 },
    { band: 'cluster', fade: 0, ditherDirection: 1 },
  ]);
});

test('projectedScreenErrorPixels scales with resolution, FOV, zoom, and bounding-sphere surface distance', () => {
  const camera = {
    isOrthographicCamera: false,
    fov: 60,
    zoom: 1,
    position: { x: 0, y: 0, z: 0 },
  };
  const err720 = projectedScreenErrorPixels({
    camera,
    sphereCenter: { x: 0, y: 0, z: 550 },
    sphereRadius: 50,
    geometricError: 1.5,
    viewportHeight: 720,
  });
  const err1440 = projectedScreenErrorPixels({
    camera,
    sphereCenter: { x: 0, y: 0, z: 550 },
    sphereRadius: 50,
    geometricError: 1.5,
    viewportHeight: 1440,
  });
  assert.ok(Math.abs(err1440 - err720 * 2) < 1e-9);

  // Inside the bounding sphere forces infinite screen error so full detail is required.
  assert.equal(projectedScreenErrorPixels({
    camera,
    sphereCenter: { x: 0, y: 0, z: 30 },
    sphereRadius: 50,
    geometricError: 1.5,
    viewportHeight: 1080,
  }), Number.POSITIVE_INFINITY);

  // Narrower FOV / higher zoom increases projected pixel error.
  camera.zoom = 2;
  const zoomed = projectedScreenErrorPixels({
    camera,
    sphereCenter: { x: 0, y: 0, z: 550 },
    sphereRadius: 50,
    geometricError: 1.5,
    viewportHeight: 720,
  });
  assert.ok(Math.abs(zoomed - err720 * 2) < 1e-9);

  // Orthographic projection uses world view height and zoom.
  const ortho = { isOrthographicCamera: true, top: 100, bottom: -100, zoom: 2 };
  assert.equal(projectedScreenErrorPixels({
    camera: ortho,
    sphereCenter: { x: 0, y: 0, z: 9999 },
    sphereRadius: 50,
    geometricError: 2,
    viewportHeight: 1000,
  }), 20);
});

test('wantsHlodProxyByScreenError applies symmetric boundary hysteresis', () => {
  // With maxScreenErrorPixels = 6.0 and hysteresis = 0.15:
  // demote detail -> proxy at <= 5.1 px; promote proxy -> detail at > 6.9 px.
  assert.equal(wantsHlodProxyByScreenError({
    pixelError: 5.5,
    maxScreenErrorPixels: 6.0,
    previousProxy: false,
    hysteresisRatio: 0.15,
  }), false);
  assert.equal(wantsHlodProxyByScreenError({
    pixelError: 5.0,
    maxScreenErrorPixels: 6.0,
    previousProxy: false,
    hysteresisRatio: 0.15,
  }), true);
  assert.equal(wantsHlodProxyByScreenError({
    pixelError: 6.8,
    maxScreenErrorPixels: 6.0,
    previousProxy: true,
    hysteresisRatio: 0.15,
  }), true);
  assert.equal(wantsHlodProxyByScreenError({
    pixelError: 7.0,
    maxScreenErrorPixels: 6.0,
    previousProxy: true,
    hysteresisRatio: 0.15,
  }), false);
  assert.equal(wantsHlodProxyByScreenError({
    pixelError: Number.POSITIVE_INFINITY,
    maxScreenErrorPixels: 6.0,
    previousProxy: true,
    hysteresisRatio: 0.15,
  }), false);
});
