// P6 tests (docs/plans/visual-realism/07-relief-reflections-2026-12-20.md, P6, and the
// P5–P7 vectors of 12-examples-2026-12-20.md).
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three/webgpu';
import { dFdx, dFdy, texture, uniform, uv as uvNode, vec2 } from 'three/tsl';
import { buildShader, shaderTestRenderer } from '../helpers/buildShader.js';
import {
  RELIEF_MAX_MM, bisectionBound, reliefDepthM, reliefLayers, reliefRefinements, reliefWeights, traceRelief,
} from '../../src/render/realism/relief/reliefReference.js';
import { reliefUvNode } from '../../src/render/realism/relief/reliefNode.js';

const near = (a, b, e = 1e-9, m = '') => assert.ok(Math.abs(a - b) <= e, `${m} ${a} ≈ ${b}`);
const vector = { Vt: [0.6, 0, 0.8], D: 0.024, M: [1.6, 1.6], F: 0.001 };

test('worked vector: offset, pixels, layers and the exact intersection at H = .25', () => {
  const w = reliefWeights({ ...vector, d: 1 });
  near(w.offset[0], 0.01125, 1e-12);
  assert.equal(w.offset[1], 0);
  near(w.px, 18, 1e-9);
  assert.equal(w.high, 1);
  assert.equal(w.march, 1);
  const layers = reliefLayers(0.8, w.high);
  assert.equal(layers, 14);
  const refinements = reliefRefinements('desktop');
  near(bisectionBound(layers, refinements), 1 / 224, 1e-15);
  const r = traceRelief([0.3, 0.4], w, () => 0.25, layers, refinements);
  near(r.tHit, 0.75, 1 / 224);
  near(0.3 - r.uv[0], 0.0084375, 0.000050224);
  assert.ok(r.taps <= 1 + 14 + 3);
  const head = traceRelief([0.3, 0.4], reliefWeights({ ...vector, Vt: [0, 0, 1], d: 1 }), () => 0.25, 14, 3);
  assert.deepEqual(head.uv, [0.3, 0.4], 'z = 1 projects to no shift');
  const farAway = reliefWeights({ ...vector, d: 20 });
  assert.equal(farAway.simple, 0);
  assert.equal(farAway.march, 0);
  const skipped = traceRelief([0.3, 0.4], farAway, () => 0.25, 14, 3);
  assert.deepEqual(skipped, { uv: [0.3, 0.4], taps: 0, tHit: null }, 'no taps at all');
});

test('heights 0, .25 and 1; an analytic line; both U directions', () => {
  const w = reliefWeights({ ...vector, d: 1 });
  const layers = 14;
  assert.equal(traceRelief([0, 0], w, () => 1, layers, 3).tHit, 0, 'top surface does not move');
  near(traceRelief([0, 0], w, () => 0, layers, 3).tHit, 1, bisectionBound(layers, 3), 'floor');
  // Height ramp h = .5 + 40·u: along uv - t·offset the depth is .5 + 40·offset·t, so the
  // ray meets the surface at t = .5 / (1 - 40·offset).
  const line = ([u]) => 0.5 + 40 * u;
  const r = traceRelief([0, 0], w, line, layers, 3);
  const exact = 0.5 / (1 - 40 * w.offset[0]);
  near(r.tHit, exact, bisectionBound(layers, 3));
  const mirrored = reliefWeights({ ...vector, Vt: [-0.6, 0, 0.8], d: 1 });
  const m = traceRelief([0, 0], mirrored, ([u]) => 0.5 - 40 * u, layers, 3);
  near(m.tHit, exact, bisectionBound(layers, 3));
  near(m.uv[0], -r.uv[0], 1e-12, 'mirror image across U');
});

test('handedness, tiled origin, z near zero and the chart edge guard', () => {
  const inverted = reliefWeights({ ...vector, Vt: [0, -0.6, 0.8], d: 1 });
  assert.ok(inverted.offset[1] < 0, 'an inverted bitangent flips V only');
  const h = ([u, v]) => 0.5 + 0.25 * Math.sin(2 * Math.PI * (u + v));
  const w = reliefWeights({ ...vector, d: 1 });
  const a = traceRelief([0.2, 0.3], w, h, 14, 3);
  const b = traceRelief([7.2, -4.7], w, h, 14, 3);
  near(a.uv[0] + 7, b.uv[0], 1e-9, 'repeat-wrapped tiles cross integer UVs');
  near(a.uv[1] - 5, b.uv[1], 1e-9);
  const grazing = reliefWeights({ ...vector, Vt: [0.999, 0, 0.04], d: 1 });
  assert.equal(grazing.guard, 0);
  assert.equal(grazing.simple, 0, 'z below .12 turns relief off');
  const edge = reliefWeights({ ...vector, d: 1, edgeUv: [0.005, 0.5], texelUv: 1 / 512 });
  assert.equal(edge.guard, 0, 'too close to a chart boundary');
  const inside = reliefWeights({ ...vector, d: 1, edgeUv: [0.5, 0.5], texelUv: 1 / 512 });
  assert.equal(inside.guard, 1);
});

test('eligibility: family limits, positive depth, height range and metres per UV', () => {
  assert.equal(RELIEF_MAX_MM.cobble, 24);
  assert.equal(reliefDepthM('cobble', 30), 0.024);
  assert.equal(reliefDepthM('roof', 5), 0.005);
  assert.equal(reliefDepthM('cloth', 30), 0);
  assert.equal(reliefDepthM('cobble', 30, { heightRange: 1 / 255 }), 0);
  assert.equal(reliefDepthM('cobble', 30, { metresPerUv: [0, 1] }), 0);
});

test('distance sweep 0–65 m: weights ordered, faded, and a flat height never moves the UV past its bound', () => {
  for (const z of [0.1, 0.2, 0.4, 0.8, 1]) {
    const Vt = [Math.sqrt(1 - z * z), 0, z];
    let previous = null;
    for (let step = 0; step <= 1300; step += 1) {
      const d = step * 0.05;
      const w = reliefWeights({ ...vector, Vt, d });
      assert.ok(w.high <= w.march + 1e-12 && w.march <= w.guard + 1e-12);
      if (previous) {
        assert.ok(w.march <= previous.march + 1e-12, 'march never grows with distance');
        assert.ok(w.simple <= previous.simple + 1e-12);
        assert.ok(w.normalDetail <= previous.normalDetail + 1e-12);
      }
      previous = w;
      const layers = reliefLayers(z, w.high);
      assert.ok(layers >= 6 && layers <= 24);
      const r = traceRelief([0.5, 0.5], w, () => 0.4, layers, 3);
      const shift = Math.abs(0.5 - r.uv[0]);
      const bound = Math.abs(w.offset[0]) * (bisectionBound(layers, 3) * w.march + 0.6 * (w.simple * (1 - w.march) + w.march));
      assert.ok(shift <= bound + 1e-12, `d ${d} z ${z}`);
      if (d >= 60) assert.equal(w.normalDetail, 0);
      if (d >= 20) assert.deepEqual(r.uv, [0.5, 0.5]);
    }
  }
  assert.equal(reliefLayers(0, 1, 'reduced'), 12, 'reduced caps at 12');
  assert.equal(reliefRefinements('reduced'), 2);
  assert.equal(reliefLayers(0, 1, 'desktop', 10) + 1 + reliefRefinements('desktop', 2), 13, 'paving caps (10 + 2)');
});

function heightTexture() {
  const data = new Uint8Array(16 * 16 * 4).map((_, i) => (i * 37) & 255);
  const t = new THREE.DataTexture(data, 16, 16);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

function reliefMaterial(enabled) {
  const material = new THREE.MeshStandardNodeMaterial();
  const albedo = heightTexture();
  const uv0 = uvNode();
  if (!enabled) {
    material.colorNode = texture(albedo, uv0);
    return material;
  }
  const height = heightTexture();
  const gx = dFdx(uv0);
  const gy = dFdy(uv0);
  const reliefUv = reliefUvNode({
    uv: uv0, offset: vec2(uniform(0.01), uniform(0)), simple: uniform(1), march: uniform(1), layers: uniform(14, 'int'), refinements: 3,
    heightAt: p => texture(height, p).grad(gx, gy).r,
  });
  material.colorNode = texture(albedo, reliefUv).grad(gx, gy);
  return material;
}

for (const forceWebGL of [false, true]) {
  test(`relief node compiles with a real loop and break (${forceWebGL ? 'WebGL' : 'WebGPU'}); disabled adds nothing`, () => {
    const renderer = shaderTestRenderer({ forceWebGL });
    const geometry = new THREE.PlaneGeometry();
    const on = buildShader(new THREE.Mesh(geometry, reliefMaterial(true)), renderer);
    const off = buildShader(new THREE.Mesh(geometry, reliefMaterial(false)), shaderTestRenderer({ forceWebGL }));
    assert.match(on.fragmentShader, /\bfor\s*\(/);
    assert.match(on.fragmentShader, /\bbreak\b/);
    assert.match(on.fragmentShader, forceWebGL ? /textureGrad/ : /textureSampleGrad/);
    assert.doesNotMatch(off.fragmentShader, /\bbreak\b/);
    const bindings = s => (s.match(forceWebGL ? /uniform\s+(?:highp\s+)?sampler2D/g : /var\s+\w+\s*:\s*texture_2d/g) ?? []).length;
    assert.equal(bindings(on.fragmentShader), bindings(off.fragmentShader) + 1, 'relief adds exactly the height map');
    assert.doesNotMatch(on.vertexShader, /dFd|dpdx/);
  });
}
