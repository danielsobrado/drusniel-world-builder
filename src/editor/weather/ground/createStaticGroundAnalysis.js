import * as THREE from 'three/webgpu';
import { RevisionedGroundAnalysis } from './RevisionedGroundAnalysis.js';

export function createStaticGroundAnalysis(name, size, fragmentNode) {
  const target = new THREE.RenderTarget(size, size, {
    format: THREE.RGBAFormat, type: THREE.FloatType, colorSpace: THREE.NoColorSpace,
    minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter,
    depthBuffer: false, stencilBuffer: false, generateMipmaps: false,
  });
  target.texture.name = name;
  const material = new THREE.NodeMaterial();
  material.name = name;
  material.fragmentNode = fragmentNode;
  material.toneMapped = false;
  material.depthTest = false;
  material.depthWrite = false;
  material.blending = THREE.NoBlending;
  return new RevisionedGroundAnalysis(target, new THREE.QuadMesh(material));
}
