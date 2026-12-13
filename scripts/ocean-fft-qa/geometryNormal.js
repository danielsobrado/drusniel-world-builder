import * as THREE from 'three/webgpu';
import { abs, positionGeometry, positionWorld, sin, smoothstep, uniform, vec2, vec3, vec4 } from 'three/tsl';
import { oceanCarrierSurfaceSlope } from '../../src/editor/water/fft/OceanGeometryNodes.js';

const SIZE = 128;
const EXPECTED = [0.125, -0.2];
const TOLERANCE = 0.002;

/** Real vertex/fragment draw: correction removes the clamped, masked,
 * interpolated short wave without changing the horizontal carrier slope.
 */
export async function geometryNormalCase({ renderer }) {
  const scene = new THREE.Scene();
  const geometry = new THREE.PlaneGeometry(16, 16, 32, 32).rotateX(-Math.PI / 2);
  const material = new THREE.MeshBasicNodeMaterial({ toneMapped: false, side: THREE.DoubleSide });
  const point = positionGeometry.xz;
  const weight = uniform(1);
  const short = sin(point.x.mul(2.4).add(point.y.mul(1.7))).mul(0.7).clamp(-0.25, 0.25)
    .mul(smoothstep(-5, 5, point.x)).mul(weight);
  // Nonuniform horizontal mapping: the expected slope is in displaced world axes.
  const x = point.x.add(sin(point.x.mul(0.4)).mul(0.4));
  const z = point.y.add(sin(point.y.mul(0.3)).mul(0.3));
  const base = x.mul(EXPECTED[0]).add(z.mul(EXPECTED[1]));
  material.positionNode = vec3(x, base.add(short), z);
  const interpolated = short.toVarying('qaShortWaveHeight');
  const corrected = oceanCarrierSurfaceSlope(positionWorld, interpolated);
  const actual = oceanCarrierSurfaceSlope(positionWorld);
  const error = abs(corrected.sub(vec2(...EXPECTED)));
  material.colorNode = vec4(error.x, error.y, actual.sub(corrected).length(), 1);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  scene.add(mesh);
  const camera = new THREE.OrthographicCamera(-6, 6, 6, -6, 0.1, 100);
  const target = new THREE.RenderTarget(SIZE, SIZE, { type: THREE.FloatType });
  const previous = renderer.getRenderTarget();
  const rows = [];
  try {
    for (const [view, y] of [['above', 20], ['below', -20]]) {
      camera.position.set(0, y, 0);
      camera.up.set(0, 0, -1);
      camera.lookAt(0, 0, 0);
      camera.updateMatrixWorld();
      for (const enabled of [0, 1]) {
        weight.value = enabled;
        renderer.setRenderTarget(target);
        renderer.render(scene, camera);
        const pixels = await renderer.readRenderTargetPixelsAsync(target, 0, 0, SIZE, SIZE);
        let maxError = 0, maxRemoved = 0, finite = true;
        for (let row = 8; row < SIZE - 8; row++) for (let col = 8; col < SIZE - 8; col++) {
          const i = 4 * (row * SIZE + col);
          finite &&= [pixels[i], pixels[i + 1], pixels[i + 2]].every(Number.isFinite);
          maxError = Math.max(maxError, pixels[i], pixels[i + 1]);
          maxRemoved = Math.max(maxRemoved, pixels[i + 2]);
        }
        rows.push({ view, enabled, finite, maxError, maxRemoved, pass: finite && maxError < TOLERANCE
          && (enabled ? maxRemoved > 0.05 : maxRemoved < TOLERANCE) });
      }
    }
    return { rows, pass: rows.every(row => row.pass) };
  } finally {
    renderer.setRenderTarget(previous);
    target.dispose();
    geometry.dispose();
    material.dispose();
  }
}
