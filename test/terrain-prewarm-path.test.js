import assert from 'node:assert/strict';
import test from 'node:test';
import { OrthographicCamera, PerspectiveCamera } from 'three/webgpu';
import { InfiniteTerrainView } from '../src/editor/InfiniteTerrainView.js';

/** A terrain view with stand-in passes that accept or refuse a camera as the real ones do. */
function fixture({ technique = 'cinematic', raysEnabled = true, post = true } = {}) {
  const drawn = [], prepared = [];
  const accepts = camera => raysEnabled && camera.isPerspectiveCamera === true;
  const direct = { current: drawn };
  const view = Object.assign(Object.create(InfiniteTerrainView.prototype), {
    scene: {},
    worldStore: { tileSize: 1 },
    streamingConfig: { loadRadius: 1 },
    chunkSize: 16,
    focusChunk: { chunkX: 0, chunkZ: 0 },
    renderer: { render: () => direct.current.push('direct') },
    godRays: { enabled: raysEnabled, technique,
      render: camera => accepts(camera) && drawn.push('god-rays') > 0,
      prewarm: camera => accepts(camera) && prepared.push('god-rays') > 0 },
    postProcessing: { render: () => post && drawn.push('post') > 0, warmup: () => post && prepared.push('post') > 0 },
  });
  return { drawn, prepared, run(camera) {
    direct.current = drawn;
    view.render(camera);
    direct.current = prepared;
    view.prewarmPostProcessing(camera);
  } };
}

test('preparation always takes the path that draws the same camera', () => {
  const cameras = { editor: new OrthographicCamera(), player: new PerspectiveCamera() };
  for (const technique of ['cinematic', 'volumetric', 'screen-space']) {
    for (const raysEnabled of [true, false]) {
      for (const post of [true, false]) {
        for (const [name, camera] of Object.entries(cameras)) {
          const f = fixture({ technique, raysEnabled, post });
          f.run(camera);
          assert.equal(f.drawn.length, 1);
          assert.deepEqual(f.prepared, f.drawn, `${name}, ${technique}, rays ${raysEnabled}, post ${post}`);
        }
      }
    }
  }
});

test('with cinematic god rays, the editor prepares post-processing and the player god rays', () => {
  const editor = fixture(), player = fixture();
  editor.run(new OrthographicCamera());
  player.run(new PerspectiveCamera());
  assert.deepEqual(editor.prepared, ['post']);
  assert.deepEqual(player.prepared, ['god-rays']);
});
