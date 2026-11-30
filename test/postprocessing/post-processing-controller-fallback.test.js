import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three/webgpu';
import { PostProcessingController } from '../../src/render/postprocessing/PostProcessingController.js';

function createController(settings = Object.freeze({ enabled: true })) {
  const renderer = {
    domElement: { clientWidth: 1280, clientHeight: 720, width: 1280, height: 720 },
    toneMapping: 7,
    toneMappingExposure: 1.12,
    getPixelRatio: () => 1,
  };
  const store = {
    get: () => settings,
    subscribe: () => () => {},
  };
  const controller = new PostProcessingController({
    renderer,
    scene: {},
    postProcessingStore: store,
    sunDirection: {},
  });
  return { controller, renderer };
}

function withoutConsoleError(callback) {
  const original = console.error;
  console.error = () => {};
  try {
    return callback();
  } finally {
    console.error = original;
  }
}

test('successful render scopes renderer output ownership to the call', () => {
  const { controller, renderer } = createController();
  let renderedWithManualOutput = false;
  controller.ensureGraph = () => {
    controller.graph = {
      topologySignature: controller.topologySignature,
      render() {
        renderedWithManualOutput = renderer.toneMapping === THREE.NoToneMapping
          && renderer.toneMappingExposure === 1;
      },
    };
    return controller.graph;
  };
  controller.updateFrame = () => {};
  controller.finishFrame = () => {};

  assert.equal(controller.render({}), true);
  assert.equal(renderedWithManualOutput, true);
  assert.equal(renderer.toneMapping, 7);
  assert.equal(renderer.toneMappingExposure, 1.12);
  controller.dispose();
});

test('render failure restores renderer output and disables the failed topology', () => {
  const { controller, renderer } = createController();
  let finished = false;
  controller.ensureGraph = () => {
    controller.graph = {
      topologySignature: controller.topologySignature,
      render() {
        throw new Error('pipeline failed');
      },
    };
    return controller.graph;
  };
  controller.updateFrame = () => {};
  controller.finishFrame = (rendered) => {
    finished = true;
    assert.equal(rendered, false);
  };

  const rendered = withoutConsoleError(() => controller.render({}));

  assert.equal(rendered, false);
  assert.equal(finished, true);
  assert.equal(controller.isCurrentTopologyFailed(), true);
  assert.equal(renderer.toneMapping, 7);
  assert.equal(renderer.toneMappingExposure, 1.12);
  controller.dispose();
});

test('frame cleanup still runs when updateFrame throws', () => {
  const { controller } = createController();
  let finished = false;
  controller.ensureGraph = () => {
    controller.graph = { topologySignature: controller.topologySignature };
    return controller.graph;
  };
  controller.updateFrame = () => {
    throw new Error('uniform update failed');
  };
  controller.finishFrame = (rendered) => {
    finished = true;
    assert.equal(rendered, false);
  };

  const rendered = withoutConsoleError(() => controller.render({}));

  assert.equal(rendered, false);
  assert.equal(finished, true);
  controller.dispose();
});

test('a disabled controller leaves the frame to the renderer and keeps its output untouched', () => {
  const { controller, renderer } = createController();
  let graphRendered = false;
  controller.ensureGraph = () => { controller.graph = { topologySignature: controller.topologySignature, render() { graphRendered = true; } }; return controller.graph; };
  controller.updateFrame = () => {};
  controller.finishFrame = () => {};
  controller.enabled = false;
  assert.equal(controller.render({}), false);
  assert.equal(graphRendered, false);
  assert.equal(renderer.toneMapping, 7);
  controller.enabled = true;
  assert.equal(controller.render({}), true);
  controller.dispose();
});

function trackGraphs(controller, precompile = async () => {}) {
  const graphs = [];
  controller.updateFrame = () => {};
  controller.finishFrame = () => {};
  controller.createGraph = (_camera, _settings, topologySignature) => {
    const graph = { topologySignature, sizes: [], disposed: false, precompile,
      resize(...size) { this.sizes.push(size); },
      dispose() { this.disposed = true; } };
    graphs.push(graph);
    return graph;
  };
  return graphs;
}

test('precompile prepares only the active topology and restores its display size', async () => {
  const { controller, renderer } = createController();
  const graphs = trackGraphs(controller);
  // The second call starts with the graph already active.
  for (let call = 0; call < 2; call += 1) {
    assert.equal(await controller.precompile({}), true);
    assert.equal(graphs.length, 1);
    assert.equal(controller.graph, graphs[0]);
    assert.equal(graphs[0].topologySignature, controller.topologySignature);
    assert.deepEqual(graphs[0].sizes.splice(0), [[8, 8, 1], [1280, 720, 1]]);
    assert.equal(renderer.toneMapping, 7);
  }
  controller.dispose();
});

test('precompile builds no graph while post-processing is disabled', async () => {
  const { controller } = createController(Object.freeze({ enabled: false }));
  const graphs = trackGraphs(controller);
  assert.equal(await controller.precompile({}), true);
  assert.equal(graphs.length, 0);
  assert.equal(controller.graph, null);
  controller.dispose();
});

test('a failed precompile leaves no disposed graph active', async () => {
  const { controller, renderer } = createController();
  const graphs = trackGraphs(controller, async () => { throw new Error('compile failed'); });
  controller.ensureGraph({});
  await assert.rejects(controller.precompile({}), /compile failed/);
  assert.equal(graphs[0].disposed, true);
  assert.equal(controller.graph, null);
  assert.equal(renderer.toneMapping, 7);
  controller.dispose();
});
