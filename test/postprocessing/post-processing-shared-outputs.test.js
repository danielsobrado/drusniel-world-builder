import assert from 'node:assert/strict';
import test from 'node:test';
import { Color, PerspectiveCamera, Scene, Vector3 } from 'three/webgpu';
import { PostProcessingHistory } from '../../src/render/postprocessing/PostProcessingHistory.js';
import {
  PostProcessingGraph,
  createPostProcessingTopologySignature,
  sharedSceneOutputs,
} from '../../src/render/postprocessing/PostProcessingGraph.js';
import { POST_PROCESSING_PRESETS } from '../../src/render/postprocessing/PostProcessingPresets.js';
import { DEFAULT_POST_PROCESSING_SETTINGS } from '../../src/render/postprocessing/PostProcessingSettings.js';

test('different topologies share one scene output node, so materials stay prepared', () => {
  const renderer = { getPixelRatio: () => 1, domElement: { width: 8, height: 8 } };
  const scene = new Scene(), camera = new PerspectiveCamera(), history = new PostProcessingHistory();
  const graphs = ['low', 'balanced'].map(id => {
    const settings = POST_PROCESSING_PRESETS[id].apply(DEFAULT_POST_PROCESSING_SETTINGS);
    return new PostProcessingGraph({ renderer, scene, camera, settings, history,
      topologySignature: createPostProcessingTopologySignature(settings),
      sunDirection: new Vector3(0, 1, 0), sunColor: new Color() });
  });
  try {
    assert.notEqual(graphs[0].topologySignature, graphs[1].topologySignature);
    for (const graph of graphs) assert.equal(graph.scenePass.getMRT(), sharedSceneOutputs());
    assert.deepEqual(Object.keys(sharedSceneOutputs().outputNodes), ['output', 'normal', 'velocity', 'material']);
    graphs[0].dispose();
    assert.equal(graphs[1].scenePass.getMRT(), sharedSceneOutputs(), 'disposing one graph leaves the others usable');
  } finally {
    graphs[1].dispose();
    history.dispose();
  }
});
