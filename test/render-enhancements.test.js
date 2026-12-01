import assert from 'node:assert/strict';
import test from 'node:test';
import { Group, PerspectiveCamera, Scene, Vector2, Vector3, WebGPUCoordinateSystem } from 'three/webgpu';
import { float, uniform, vec2, vec3 } from 'three/tsl';
import { StartupTrace } from '../src/editor/performance/StartupTrace.js';
import { RendererCreationDiagnostics } from '../src/render/RendererCreationDiagnostics.js';
import { withReflectionCapture } from '../src/render/reflections/ReflectionCapture.js';
import { preparePlanarCamera } from '../src/render/reflections/PlanarCamera.js';
import { WaterReflectionController } from '../src/render/reflections/WaterReflectionController.js';
import { resolveRenderEnhancements } from '../src/config/RenderEnhancements.js';
import { inspectRendererCapabilities } from '../src/render/RendererCapabilities.js';
import { terrainRendererProfile } from '../src/editor/materials/TerrainRendererProfile.js';
import { createSnowReliefNodes } from '../src/editor/stylized/SnowReliefShading.js';

test('r187 world experiments require explicit opt-in and bounded request settings', () => {
  assert.equal(resolveRenderEnhancements().r187.depthOnlyOcclusion, false);
  assert.equal(resolveRenderEnhancements().r187.prioritizedRequests, false);
  const config = resolveRenderEnhancements({}, '?r187DepthOnlyOcclusion=1&r187PrioritizedRequests=1');
  assert.equal(config.r187.depthOnlyOcclusion, true);
  assert.equal(config.r187.prioritizedRequests, true);
  assert.throws(() => resolveRenderEnhancements({ r187: { maxConcurrentRequests: 0 } }), /maxConcurrentRequests/);
  assert.throws(() => resolveRenderEnhancements({ r187: { depthOnlyOcclusion: 'true' } }), /depthOnlyOcclusion/);
});

test('capabilities report the initialized backend and prerequisites, including fallback', () => {
  const gpu = { backend: { isWebGPUBackend: true, device: { features: new Set(['timestamp-query']), limits: {} } },
    compileAsync() {} };
  assert.equal(inspectRendererCapabilities(gpu).revision, '187');
  assert.equal(inspectRendererCapabilities(gpu).timestampQuery, true);
  const gl = { MAX_TEXTURE_IMAGE_UNITS: 1, getParameter: (key) => key === 1 ? 16 : undefined };
  const fallback = inspectRendererCapabilities({ backend: { isWebGLBackend: true, gl } }, { requestedPipeline: 'native' });
  assert.equal(fallback.backend, 'webgl');
  assert.equal(fallback.effectivePipeline, 'standard');
  assert.equal(fallback.fallbackReason, 'webgpu-unavailable');
  assert.equal(fallback.fragmentTextureUnits, 16);
});

test('WebGL uses low water and skips texture-heavy terrain effects without changing the authored profile', () => {
  const config = { materialBake: { enabled: true }, water: { qualityTier: 'high', coast: { enabled: true } },
    ambientEffects: { snowStreaks: { enabled: true }, sandStreaks: { enabled: true } } };
  assert.equal(terrainRendererProfile(config, { forceWebGL: false }), config);
  const fallback = terrainRendererProfile(config, { forceWebGL: true });
  assert.equal(fallback.materialBake.enabled, false);
  assert.equal(fallback.water.qualityTier, 'low');
  assert.equal(fallback.water.coast.enabled, false);
  assert.equal(fallback.ambientEffects.snowStreaks.enabled, false);
  assert.equal(fallback.ambientEffects.sandStreaks.enabled, false);
  assert.equal(config.water.qualityTier, 'high');
});

test('startup spans close failures/cancellation, are bounded, and disabled mode retains nothing', async () => {
  let time = 0;
  const trace = new StartupTrace({ enabled: true, capacity: 2, clock: () => time++ });
  await assert.rejects(trace.measure('failed', async () => { throw new Error('load'); }));
  trace.begin('cancelled'); trace.dispose();
  trace.measureSync('overflow', () => 1);
  assert.deepEqual(trace.getReport().spans.map(row => row.status), ['failed', 'cancelled']);
  assert.equal(trace.getReport().activeSpans, 0);
  assert.equal(trace.getReport().dropped, 1);
  const disabled = new StartupTrace();
  disabled.measureSync('ignored', () => 1); disabled.record('build', 'terrain', 10);
  assert.equal(disabled.getReport().spans.length, 0);
  assert.equal(disabled.getReport().creation.length, 0);
});

test('renderer hooks observe all preparation paths and restore previous callbacks', () => {
  const original = function () { return 4; }, previous = () => {};
  const renderer = { backend: { createProgram: original }, debug: { onNodeBuilderCreated: previous } };
  const trace = new StartupTrace({ enabled: true });
  const adapter = new RendererCreationDiagnostics(renderer, trace);
  assert.equal(renderer.backend.createProgram(), 4);
  const builder = { object: { name: 'terrain' }, fragmentShader: 'var s : sampler;', build() { return 3; } };
  renderer.debug.onNodeBuilderCreated(builder);
  assert.equal(builder.build(), 3);
  assert.equal(trace.getReport().creation.find(row => row.kind === 'nodeBuild').maxSamplers, 1);
  adapter.dispose(); adapter.dispose();
  assert.equal(renderer.backend.createProgram, original);
  assert.equal(renderer.debug.onNodeBuilderCreated, previous);
});

test('async shader diagnostics observe completion and ignore completion after disposal', async () => {
  const trace = new StartupTrace({ enabled: true });
  const renderer = { backend: {}, debug: { onNodeBuilderCreated: null } };
  const adapter = new RendererCreationDiagnostics(renderer, trace);
  const builder = { object: { name: 'water' }, build() {}, async buildAsync() { this.fragmentShader = 'shader'; return 7; } };
  renderer.debug.onNodeBuilderCreated(builder);
  assert.equal(await builder.buildAsync(), 7);
  assert.equal(trace.getReport().creation[0].kind, 'nodeBuildAsyncWall');
  let complete;
  const late = { build() {}, buildAsync: () => new Promise(resolve => { complete = resolve; }) };
  renderer.debug.onNodeBuilderCreated(late);
  const pending = late.buildAsync(); adapter.dispose(); complete(); await pending;
  assert.equal(trace.getReport().creation.length, 1);
});

test('reflection exceptions restore targets, MRT, visibility and shadow update policy', () => {
  let target = 'main', mrt = 'gbuffer';
  const renderer = { autoClear: false, getRenderTarget: () => target, setRenderTarget: v => { target = v; },
    getMRT: () => mrt, setMRT: v => { mrt = v; } };
  const scene = new Scene(), hidden = new Group(); scene.add(hidden);
  const light = new Group(); light.shadow = { autoUpdate: true, needsUpdate: true }; scene.add(light);
  const scratch = { states: [], shadows: [] };
  assert.throws(() => withReflectionCapture(renderer, scene, [hidden], () => {
    assert.equal(hidden.visible, false); assert.equal(mrt, null);
    target = 'probe'; throw new Error('device');
  }, scratch));
  assert.equal(target, 'main'); assert.equal(mrt, 'gbuffer'); assert.equal(hidden.visible, true);
  assert.deepEqual(light.shadow, { autoUpdate: true, needsUpdate: true }); assert.equal(renderer.autoClear, false);
  assert.equal(scratch.states.length, 0); assert.equal(scratch.shadows.length, 0);
});

test('planar camera mirrors the pose and clips below a translated water plane', () => {
  const camera = new PerspectiveCamera(60, 1.5, 0.1, 200); camera.coordinateSystem = WebGPUCoordinateSystem;
  camera.position.set(5, 12, 8); camera.lookAt(0, 3, 0); camera.updateMatrixWorld();
  const mirror = preparePlanarCamera(camera, 3);
  assert.ok(Math.abs(mirror.position.y + 6) < 1e-8);
  assert.equal(mirror.near, camera.near);
  assert.notDeepEqual(mirror.projectionMatrix.elements, camera.projectionMatrix.elements);
  const above = new Vector3(0, 5, 0).applyMatrix4(mirror.matrixWorldInverse).applyMatrix4(mirror.projectionMatrix);
  const below = new Vector3(0, 2, 0).applyMatrix4(mirror.matrixWorldInverse).applyMatrix4(mirror.projectionMatrix);
  assert.ok(above.z >= 0 && below.z < 0, 'WebGPU near clip keeps only the scene above water');
});

test('local water resources are fixed-size and graph construction uses the installed TSL API', () => {
  const options = resolveRenderEnhancements({}, '?enhancements=high').waterReflections;
  const controller = new WaterReflectionController({}, options);
  assert.equal(controller.targets.length, 2);
  assert.ok(controller.sample(vec3(0, 1, 0), vec3(0.4)).isNode);
  controller.dispose(); assert.equal(controller.valid.value, 0);
  const relief = createSnowReliefNodes({ local: vec2(0), chunkCenter: uniform(new Vector2()), snow: float(1), pathMask: float(0) });
  assert.ok(relief.normal(vec3(0, 1, 0)).isNode);
  assert.equal(resolveRenderEnhancements({}, '?enhancements=high', { mobile: true }).shadowCascades, 1);
  assert.throws(() => resolveRenderEnhancements({ waterReflections: { resolution: 999 } }));
});

test('water captures publish complete probes, share reserved slack and reset cadence on rebase', () => {
  let origin = { x: 0, z: 0 }, target = null, mrt = null, draws = 0, yielding = false;
  const camera = new PerspectiveCamera(60, 1, 0.1, 200); camera.position.set(0, 8, 0); camera.updateMatrixWorld();
  const renderer = { coordinateSystem: WebGPUCoordinateSystem, autoClear: true,
    getRenderTarget: () => target, setRenderTarget: value => { target = value; }, getMRT: () => mrt, setMRT: value => { mrt = value; },
    render: () => { draws++; } };
  const view = { renderer, scene: new Scene(), floatingOrigin: { getState: () => origin }, worldStore: { generator: {} }, chunkWorldSize: 32,
    getCanonicalWater: () => ({ kind: 2, coverage: 1, surfaceHeight: 0 }) };
  const surface = { shouldYieldWork: () => yielding, waterSlots: [{ mesh: new Group(), hasWaterCoverage: true,
    terrainSlot: { descriptor: { centerWorldX: 0, centerWorldZ: 0 } } }] };
  const controller = new WaterReflectionController(view, { resolution: 128, reachMeters: 96, intervalMs: 100, planar: true });
  for (let i = 0; i < 5; i++) { controller.update(camera, surface, i); assert.equal(controller.valid.value, 0); }
  controller.update(camera, surface, 5); assert.equal(controller.valid.value, 1); assert.equal(draws, 6);
  yielding = true; controller.update(camera, surface, 106); assert.equal(draws, 6);
  controller.update(camera, surface, 106, { budgetReserved: true }); assert.equal(controller.planarValid.value, 1); assert.equal(draws, 7);
  origin = { x: 4096, z: 0 }; camera.position.x -= 4096;
  // The main-render hook must invalidate without executing budgeted captures.
  controller.prepare(camera, surface); assert.equal(controller.valid.value, 0); assert.equal(controller.planarValid.value, 0);
  assert.equal(draws, 7);
  assert.equal(controller.lastPlanar, -Infinity);
  yielding = false; controller.prewarm(camera, surface); assert.equal(controller.planarValid.value, 1);
  controller.dispose(); controller.update(camera, surface, 9999); assert.equal(draws, 14);
});

test('opt-in cold rock budget retries the back face before publishing a probe', () => {
  const config = resolveRenderEnhancements({}, '?waterColdRockDraws=1').waterReflections;
  assert.equal(resolveRenderEnhancements().waterReflections.coldRockDrawsPerCapture, 0);
  assert.equal(config.coldRockDrawsPerCapture, 1);
  assert.throws(() => resolveRenderEnhancements({}, '?waterColdRockDraws=-1'), /coldRockDrawsPerCapture/);

  const rockRoot = new Group();
  const rocks = ['a', 'b', 'c'].map(name => ({ name, isInstancedMesh: true, parent: rockRoot }));
  const other = { name: 'other', isInstancedMesh: true, parent: new Group() };
  const states = new Map(rocks.map(rock => [rock, {}]));
  const draws = [];
  let target = null;
  const originalDraw = object => {
    draws.push(object.name);
    if (states.has(object)) states.get(object).nodeBuilderState = {};
  };
  const renderer = { coordinateSystem: WebGPUCoordinateSystem, backend: { isWebGPUBackend: true },
    autoClear: false, getRenderTarget: () => target, setRenderTarget: value => { target = value; },
    getMRT: () => null, setMRT: () => {}, _objects: { get: object => object },
    _nodes: { get: object => states.get(object), nodeBuilderCache: new Map() }, _renderObjectDirect: originalDraw,
    render() { for (const object of [...rocks, other]) this._renderObjectDirect(object); } };
  const controller = new WaterReflectionController({ renderer, scene: new Scene(), chunkWorldSize: 32 }, config);
  const camera = new PerspectiveCamera();
  const surface = { rockView: { root: rockRoot }, waterSlots: [] };
  const prepared = { origin: { x: 0, z: 0 }, canonical: { x: 0, z: 0 }, wet: [] };
  const update = now => controller.update(camera, surface, now, { budgetReserved: true, prepared });
  const initialTexture = controller.cube.value;

  try {
    update(0);
    assert.deepEqual(draws.splice(0), ['a', 'other']);
    assert.equal(controller.face, 0);
    update(1);
    assert.deepEqual(draws.splice(0), ['a', 'b', 'other']);
    assert.equal(controller.face, 0);
    assert.equal(controller.cube.value, initialTexture);
    assert.equal(controller.valid.value, 0);
    assert.equal(renderer.getRenderTarget(), null);
    assert.equal(renderer._renderObjectDirect, originalDraw);

    update(2);
    assert.deepEqual(draws.splice(0), ['a', 'b', 'c', 'other']);
    assert.equal(controller.face, 1);
    for (let now = 3; now < 7; now += 1) update(now);
    assert.equal(controller.face, 5);
    assert.equal(controller.cube.value, initialTexture);
    update(7);
    assert.equal(controller.face, 0);
    assert.equal(controller.valid.value, 1);
    assert.notEqual(controller.cube.value, initialTexture);
  } finally {
    controller.dispose();
  }
});

test('streamed scenery prepares in the render context of the real cube faces', () => {
  let target = null, renderedCamera = null;
  const rendered = [];
  const renderer = { coordinateSystem: WebGPUCoordinateSystem, autoClear: false,
    getRenderTarget: () => target, setRenderTarget: value => { target = value; },
    getMRT: () => null, setMRT: () => {},
    render: (_scene, camera) => { rendered.push(target); renderedCamera = camera; } };
  const controller = new WaterReflectionController({ renderer, scene: new Scene(), chunkWorldSize: 32 },
    resolveRenderEnhancements().waterReflections);
  const rockRoot = new Group(), plantRoot = new Group(), rock = new Group(), plant = new Group();
  rockRoot.add(rock);
  plantRoot.add(plant);
  const roots = [rockRoot, plantRoot];
  try {
    controller.face = 3;
    controller.prepareDraws([new Group()], roots);
    controller.prepareDraws([rock], []);
    assert.equal(rendered.length, 0, 'only streamed scenery pays for the extra pass');

    controller.prepareDraws([plant], roots);
    assert.equal(rendered.length, 1, 'a batch without a rock is prepared too');
    controller.prepareDraws([new Group(), rock], roots);
    assert.equal(rendered.length, 2);
    // The fields of Three's RenderContexts key: a mismatch would prepare a context no face uses.
    const contextKey = ({ textures, texture, samples, depthBuffer, stencilBuffer }) => [
      textures.length, texture.format, texture.type, samples, depthBuffer, stencilBuffer];
    for (const face of controller.targets) {
      assert.notEqual(rendered[0], face, 'an unfinished cube keeps its completed faces');
      assert.deepEqual(contextKey(rendered[0]), contextKey(face));
    }
    assert.ok(renderedCamera.isPerspectiveCamera);
    assert.equal(controller.face, 3);
    assert.equal(target, null, 'the caller render target is restored');
  } finally {
    controller.dispose();
  }
  controller.prepareDraws([rock], roots);
  assert.equal(rendered.length, 2);
});

test('the startup scene prepares for the cube faces without its water', () => {
  let target = null;
  const rendered = [], water = new Group(), tree = new Group(), scene = new Scene();
  scene.add(water, tree);
  const renderer = { coordinateSystem: WebGPUCoordinateSystem, autoClear: false,
    getRenderTarget: () => target, setRenderTarget: value => { target = value; },
    getMRT: () => null, setMRT: () => {},
    render: () => rendered.push({ target, water: water.visible, tree: tree.visible }) };
  const controller = new WaterReflectionController({ renderer, scene, chunkWorldSize: 32 },
    resolveRenderEnhancements().waterReflections);
  try {
    controller.prepareScene({ waterSlots: [{ mesh: water }] });
    assert.equal(rendered.length, 1);
    assert.ok(!controller.targets.includes(rendered[0].target));
    assert.deepEqual([rendered[0].water, rendered[0].tree], [false, true], 'captures never draw the water');
    assert.equal(water.visible, true);
    assert.equal(target, null);
    assert.equal(controller.face, 0);
    assert.equal(controller.valid.value, 0, 'preparing publishes no reflection');
  } finally {
    controller.dispose();
  }
  controller.prepareScene({ waterSlots: [{ mesh: water }] });
  assert.equal(rendered.length, 1);
});
