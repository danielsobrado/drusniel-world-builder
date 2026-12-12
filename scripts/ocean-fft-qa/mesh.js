import * as THREE from 'three/webgpu';
import { modelWorldMatrix, positionGeometry, sin, vec3, vec4 } from 'three/tsl';
import { createRefinedOceanGeometry } from '../../src/editor/stylized/OceanMeshRefinement.js';

const SIZE = 256;

/** Mixed-resolution neighbours must share the same displaced boundary, in a real draw. */
export async function oceanMeshSeamCase({ renderer }) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0);
  const base = new THREE.PlaneGeometry(16, 16, 8, 8);
  const refined = createRefinedOceanGeometry(8, 16);
  const material = new THREE.MeshBasicNodeMaterial({ color: 0xffffff, toneMapped: false });
  const point = modelWorldMatrix.mul(vec4(positionGeometry, 1));
  material.positionNode = positionGeometry.add(vec3(sin(point.y.mul(0.65)).mul(0.35),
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
    renderer.render(scene, camera);
    const pixels = await renderer.readRenderTargetPixelsAsync(target, 0, 0, SIZE, SIZE);
    let holes = 0, checked = 0;
    for (let y = 16; y < SIZE - 16; y++) for (let x = SIZE / 2 - 12; x < SIZE / 2 + 12; x++) {
      checked++;
      if (pixels[4 * (y * SIZE + x)] < 128) holes++;
    }
    return { checked, holes, baseTriangles: base.index.count / 3, refinedTriangles: refined.index.count / 3, pass: holes === 0 };
  } finally {
    renderer.setRenderTarget(previous);
    target.dispose(); base.dispose(); refined.dispose(); material.dispose();
  }
}
