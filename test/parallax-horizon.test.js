import test from 'node:test';
import assert from 'node:assert/strict';
import { Color, Group, Vector3 } from 'three/webgpu';
import { uniform } from 'three/tsl';
import { ParallaxHorizon } from '../src/editor/world/vista/ParallaxHorizon.js';

function setup(quality = 'high', sky = {}) {
  const horizon = { quality, columns: 64, highColumns: 128, ceilingMeters: 6000, radii: [1.2, 1.5],
    sliceMs: 0.25, transitionMs: 300, bandSlope: 0.1, radialSearchMeters: 80, haze: [0.1, 0.2] };
  const view = {
    mesh: new Group(), radius: 60000, worldStore: { tileSize: 10 }, snowBiomeCover: {},
    snowLine: 900, snowFade: 200, rockColor: new Color(), snowColor: new Color(),
    vistaConfig: { horizon, cavityStrength: 0.2 },
  };
  const layer = new ParallaxHorizon(view, uniform(new Vector3(0, 1, 0)), sky, 1.5);
  function schedule(x, height = 1000) {
    const relief = { generator: { seaLevel: 0 }, sampleMacroColumn: () => ({ height, tileId: height ? 1 : 0 }),
      sample: (cx, cz, base) => base };
    layer.schedule({ originX: x, originZ: 0, relief }, view);
    view.builtOriginX = x;
    view.builtOriginZ = 0;
  }
  return { layer, view, schedule };
}

test('only complete profiles publish and the old shell stays anchored while baking', () => {
  const { layer, view, schedule } = setup();
  schedule(0);
  layer.advance(view);
  const original = layer.current.atlas.image.data.slice();
  schedule(4000, 2100);
  layer.advance(view, () => true);
  assert.equal(layer.mesh.position.x, -4000);
  assert.deepEqual(layer.current.atlas.image.data, original);
  schedule(8000, 3000);
  layer.advance(view);
  assert.equal(layer.mesh.position.x, 0);
  assert.equal(layer.shift.value.x, -8000);
  assert.equal(layer.summit.value, Math.fround(3000 * 72000 / 71920));
  assert.deepEqual(layer.previous.atlas.image.data, original);
  assert.equal(layer.stats.generation, 2);
  schedule(8000);
  assert.equal(layer.pending, null);
  schedule(60000);
  assert.equal(layer.mesh.visible, false);
  layer.advance(view);
  assert.equal(layer.transitionStart, null);
  schedule(64000, 0);
  layer.advance(view);
  assert.equal(layer.mesh.visible, false);
  assert.equal(layer.last, null);
  layer.dispose();
  assert.equal(view.mesh.children.length, 0);
});

test('balanced and missing atmosphere use one profile with no history', () => {
  for (const [sky, expected] of [[{}, 'balanced'], [null, 'original']]) {
    const { layer } = setup('balanced', sky);
    assert.equal(layer.stats.quality, expected);
    assert.equal(layer.mesh.material.fog, expected === 'original');
    assert.equal(layer.previous, null);
    assert.equal(layer.current.detail, null);
    layer.dispose();
  }
});
