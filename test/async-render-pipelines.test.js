import assert from 'node:assert/strict';
import test from 'node:test';
import { BoxGeometry, Mesh, MeshBasicMaterial, Scene } from 'three/webgpu';
import { collectRenderPipelines } from '../src/render/preparation/AsyncRenderPipelines.js';
import { StreamedDrawPreparation } from '../src/render/preparation/StreamedDrawPreparation.js';

/** Records how each pipeline was requested and lets the test finish async ones. */
function fakeRenderer() {
  const requests = [];
  class Backend {
    isWebGPUBackend = true;
    get() { return {}; }
    createRenderPipeline(renderObject, promises = null) {
      const request = { object: renderObject.object, async: promises !== null };
      if (promises) promises.push(new Promise(resolve => { request.finish = resolve; }));
      requests.push(request);
    }
  }
  return { backend: new Backend(), requests };
}

const settle = () => new Promise(resolve => setImmediate(resolve));

function fixture(count, { pipelinesFor = () => true } = {}) {
  const scene = new Scene(), geometry = new BoxGeometry();
  const meshes = Array.from({ length: count }, () => new Mesh(geometry, new MeshBasicMaterial()));
  scene.add(...meshes);
  const renderer = fakeRenderer();
  const preparation = new StreamedDrawPreparation({ scene, renderer, settings: { enabled: true, meshesPerFrame: 1 },
    render: (camera, targets) => {
      for (const object of targets) if (pipelinesFor(object)) renderer.backend.createRenderPipeline({ object });
    } });
  preparation.register(scene);
  return { scene, meshes, preparation, requests: renderer.requests, dispose() {
    preparation.dispose(); geometry.dispose(); for (const mesh of meshes) mesh.material.dispose();
  } };
}

test('only accepted draws compile asynchronously, and the backend is restored', () => {
  const renderer = fakeRenderer();
  const { backend, requests } = renderer;
  const wanted = {}, visible = {}, supplied = [];
  const pending = collectRenderPipelines(renderer, ({ object }) => object === wanted, () => {
    backend.createRenderPipeline({ object: wanted });
    backend.createRenderPipeline({ object: visible });
    backend.createRenderPipeline({ object: wanted }, supplied);
  });
  assert.deepEqual(requests.map(request => request.async), [true, false, true]);
  assert.equal(pending.length, 1);
  assert.equal(supplied.length, 1, "compileAsync keeps its own promise list");
  assert.equal(Object.hasOwn(backend, 'createRenderPipeline'), false);
  assert.throws(() => collectRenderPipelines(renderer, () => true, () => { throw new Error('render'); }), /render/);
  assert.equal(Object.hasOwn(backend, 'createRenderPipeline'), false);
  const diagnostic = () => {};
  backend.createRenderPipeline = diagnostic;
  collectRenderPipelines(renderer, () => true, () => {});
  assert.equal(backend.createRenderPipeline, diagnostic, 'a diagnostics wrapper survives');
  let rendered = false;
  assert.deepEqual(collectRenderPipelines({}, () => true, () => { rendered = true; }), []);
  assert.ok(rendered, 'other backends still render');
});

test('a streamed draw stays pending and hidden until its pipelines finish', async () => {
  const f = fixture(1), [mesh] = f.meshes;
  try {
    f.preparation.flush({});
    assert.equal(f.requests[0].async, true);
    f.preparation.flush({});
    assert.equal(f.requests.length, 1, 'a compiling draw is not rendered again');
    await settle();
    f.preparation.flush({});
    assert.equal(f.preparation.isMaterialReady(mesh, mesh.material), false);
    assert.ok(f.preparation.pending.has(mesh), 'readiness and residency still see it as pending');
    f.preparation.hidePending();
    assert.equal(mesh.visible, false);
    f.requests[0].finish();
    await settle();
    f.preparation.flush({});
    assert.ok(f.preparation.isMaterialReady(mesh, mesh.material));
    assert.equal(f.preparation.pending.size, 0);
    assert.equal(mesh.visible, true);
  } finally { f.dispose(); }
});

test('a draw sharing an unfinished pipeline waits for the draw that requested it', async () => {
  const f = fixture(2, { pipelinesFor: object => object === f.meshes[0] });
  const [first, second] = f.meshes;
  try {
    f.preparation.flush({}, null, undefined, null, true);
    f.preparation.flush({}, null, undefined, null, true);
    assert.equal(f.requests.length, 1);
    await settle();
    f.preparation.flush({});
    assert.equal(f.preparation.isMaterialReady(second, second.material), false);
    f.requests[0].finish();
    await settle();
    f.preparation.flush({});
    for (const mesh of [first, second]) assert.ok(f.preparation.isMaterialReady(mesh, mesh.material));
  } finally { f.dispose(); }
});

test('compiling draws are capped without reserving frame time, and free their place', async () => {
  const f = fixture(10);
  try {
    for (let i = 0; i < 10; i++) f.preparation.flush({});
    assert.equal(f.requests.length, 8);
    let reservations = 0;
    for (let i = 0; i < 10; i++) f.preparation.beginFrame({ reserve: () => { reservations++; return null; } });
    assert.equal(reservations, 0);
    for (const request of f.requests) request.finish();
    await settle();
    for (let i = 0; i < 2; i++) f.preparation.flush({});
    assert.equal(f.requests.length, 10);
  } finally { f.dispose(); }
});

test('cancelled or replaced draws never publish the pipelines they started with', async () => {
  const f = fixture(2), [cancelled, replaced] = f.meshes;
  const replacement = new MeshBasicMaterial();
  try {
    f.preparation.flush({});
    f.preparation.flush({});
    f.preparation.cancel(cancelled);
    f.preparation.requestMaterial(replaced, replacement);
    for (const request of f.requests) request.finish();
    await settle();
    f.preparation.beginFrame({ reserve: () => null });
    assert.equal(f.preparation.isMaterialReady(cancelled, cancelled.material), false);
    assert.equal(f.preparation.pending.has(cancelled), false);
    assert.equal(f.preparation.isMaterialReady(replaced, replacement), false);
    assert.ok(f.preparation.pending.has(replaced));
    f.preparation.flush({});
    f.requests.at(-1).finish();
    await settle();
    f.preparation.flush({});
    assert.ok(f.preparation.isMaterialReady(replaced, replacement), 'the replacement is prepared next');
  } finally { f.dispose(); replacement.dispose(); }
});

test('cancelling compiling draws releases mesh references while keeping the driver backlog capped', async () => {
  const f = fixture(10);
  try {
    for (let i = 0; i < 8; i++) f.preparation.flush({});
    assert.equal(f.requests.length, 8);
    // Cancel all 8 compiling meshes while their GPU pipelines are still in flight.
    for (let i = 0; i < 8; i++) f.preparation.cancel(f.meshes[i]);
    assert.equal(f.preparation.compileJobs.size, 0, 'empty cancelled jobs are removed immediately');
    assert.equal(f.preparation.compiling.size, 0);
    assert.equal(f.preparation.inFlightPipelineDraws, 8, 'unsettled driver compilations still count');
    // Cap still prevents starting more work until driver pipelines settle.
    f.preparation.flush({});
    assert.equal(f.requests.length, 8, 'cancelled in-flight pipelines still enforce the cap');
    // Settling the driver pipelines frees the slots for the remaining 2 meshes.
    for (const request of f.requests) request.finish();
    await settle();
    assert.equal(f.preparation.inFlightPipelineDraws, 0);
    assert.equal(f.preparation.activePipelines.size, 0);
    f.preparation.flush({});
    f.preparation.flush({});
    assert.equal(f.requests.length, 10);
  } finally { f.dispose(); }
});

test('a draw sharing a pipeline from a cancelled draw still waits for that pipeline to finish', async () => {
  const f = fixture(2, { pipelinesFor: object => object === f.meshes[0] });
  const [first, second] = f.meshes;
  try {
    f.preparation.flush({}, null, undefined, null, true);
    f.preparation.cancel(first);
    assert.equal(f.preparation.compileJobs.size, 0);
    assert.equal(f.preparation.activePipelines.size, 1);
    f.preparation.flush({}, null, undefined, null, true);
    await settle();
    f.preparation.flush({});
    assert.equal(f.preparation.isMaterialReady(second, second.material), false,
      'second draw waits for the shared pipeline even though the first draw was cancelled');
    f.requests[0].finish();
    await settle();
    f.preparation.flush({});
    assert.ok(f.preparation.isMaterialReady(second, second.material));
  } finally { f.dispose(); }
});
