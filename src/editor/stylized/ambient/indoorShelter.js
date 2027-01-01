import * as THREE from 'three/webgpu';
import { frameUniform } from '../../../render/FrameUniforms.js';
import { insideShelterNode } from '../leaves/fallingLeavesMaterial.js';

/**
 * The building the viewer stands in, in render space, for everything that floats or falls
 * round the camera. WorldAmbience keeps it; a negative half width is none.
 */
export const indoorShelter = Object.freeze({
  placement: frameUniform(new THREE.Vector4(0, 0, 1, 0)),
  extent: frameUniform(new THREE.Vector4(-1, -1, 0, 0)),
});

/** 1 at a render-space point out of doors, 0 inside the building round the viewer. */
export function outdoorsNode(point) {
  return insideShelterNode(point, indoorShelter.placement, indoorShelter.extent).oneMinus();
}
