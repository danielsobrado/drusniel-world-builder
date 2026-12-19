import * as THREE from 'three/webgpu';
import { cameraViewMatrix, normalize, vec4 } from 'three/tsl';
import { personNodes } from './personNodes.js';
import { personCanopyFill } from './personCanopyFill.js';

/** People out in the world, in the light of its sun and sky. */
export function createWorldPersonMaterial() {
  const material = new THREE.MeshStandardNodeMaterial({ name: 'world-people', roughness: 0.88, metalness: 0, alphaTest: 0.5 }), { position, normal, albedo, shown, hollow } = personNodes({ topples: true });
  material.positionNode = position;
  material.normalNode = normalize(cameraViewMatrix.mul(vec4(normal, 0)).xyz);
  material.colorNode = albedo.mul(hollow);
  material.opacityNode = shown;
  // V01: canopy-coloured sky fill under the trees (no change while off).
  const canopyFill = personCanopyFill(material.colorNode, normal);
  if (canopyFill) material.emissiveNode = canopyFill;
  return material;
}
