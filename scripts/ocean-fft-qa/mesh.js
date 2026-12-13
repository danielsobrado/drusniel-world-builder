import * as THREE from 'three/webgpu';
import { modelWorldMatrix, positionGeometry, sin, uniform, uv, vec3, vec4 } from 'three/tsl';
import { oceanMorphUvNode } from '../../src/editor/stylized/OceanMeshMorphNodes.js';
import { createRefinedOceanGeometry } from '../../src/editor/stylized/OceanMeshRefinement.js';

const SIZE = 256;

/** Mixed-resolution neighbours must share the same displaced boundary, in a real draw. */
export async function oceanMeshSeamCase({ renderer }) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0);
  const base = new THREE.PlaneGeometry(16, 16, 8, 8);
  const refined = createRefinedOceanGeometry(8, 16);
  const material = new THREE.MeshBasicNodeMaterial({ color: 0xffffff, toneMapped: false });
  const weight = uniform(0);
  const local = positionGeometry.add(vec3(oceanMorphUvNode(uv(), 8, weight).sub(uv()).mul(16), 0));
  const point = modelWorldMatrix.mul(vec4(local, 1));
  material.positionNode = local.add(vec3(sin(point.y.mul(0.65)).mul(0.35),
    sin(point.x.mul(0.4)).mul(0.25), sin(point.x.mul(0.6).add(point.y.mul(0.8))).mul(0.6)));
  const left = new THREE.Mesh(base, material), right = new THREE.Mesh(refined, material);
  left.position.x = -8; right.position.x = 8;
  scene.add(left, right);
  const camera = new THREE.OrthographicCamera(-12, 12, 6, -6, 0.1, 100);
  camera.position.z = 20;
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
  const target = new THREE.RenderTarget(SIZE, SIZE);
  const previous = renderer.getRenderTarget();
  try {
    renderer.setRenderTarget(target);
    const rows = [];
    right.geometry = base;
    renderer.render(scene, camera);
    const baseline = await renderer.readRenderTargetPixelsAsync(target, 0, 0, SIZE, SIZE);
    right.geometry = refined;
    for (const amount of [0, 0.1, 0.25, 0.5, 0.75, 1, 0.5, 0]) {
      weight.value = amount;
      renderer.render(scene, camera);
      const pixels = await renderer.readRenderTargetPixelsAsync(target, 0, 0, SIZE, SIZE);
      let holes = 0, checked = 0, endpointDifferences = 0;
      for (let y = 16; y < SIZE - 16; y++) for (let x = SIZE / 2 - 12; x < SIZE / 2 + 12; x++) {
        checked++;
        if (pixels[4 * (y * SIZE + x)] < 128) holes++;
      }
      if (amount === 0) for (let i = 0; i < pixels.length; i += 4) {
        if (Math.abs(pixels[i] - baseline[i]) > 1) endpointDifferences++;
      }
      rows.push({ amount, checked, holes, endpointDifferences, pass: holes === 0 && endpointDifferences <= SIZE });
    }
    return { rows, baseTriangles: base.index.count / 3, refinedTriangles: refined.index.count / 3, pass: rows.every(row => row.pass) };
  } finally {
    renderer.setRenderTarget(previous);
    target.dispose(); base.dispose(); refined.dispose(); material.dispose();
  }
}
