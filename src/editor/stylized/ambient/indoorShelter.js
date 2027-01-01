import * as THREE from 'three/webgpu';
import { cameraPosition, vec2, vec3 } from 'three/tsl';
import { frameUniform } from '../../../render/FrameUniforms.js';
import { insideShelterNode } from '../leaves/fallingLeavesMaterial.js';

/**
 * The building the viewer stands in, in render space, for everything that floats or falls
 * round the camera. WorldAmbience keeps it; a negative half width is none. `extent` is half width,
 * half depth, top, and how far in the viewer is (`indoorDepth`).
 */
export const indoorShelter = Object.freeze({
  placement: frameUniform(new THREE.Vector4(0, 0, 1, 0)),
  extent: frameUniform(new THREE.Vector4(-1, -1, 0, 0)),
});

/** Metres in from the eaves over which the air of the street gives way to the air of the room. */
const DOORWAY = 1.6;

/** 0 at the edge of a shelter to 1 well inside it, at a canonical point: what changes indoors changes on the way in. */
export function indoorDepth({ x, z, cos, sin, halfWidth, halfDepth }, point) {
  const planX = point.x - x, planZ = z - point.z;
  const clear = Math.min(halfWidth - Math.abs(cos * planX - sin * planZ), halfDepth - Math.abs(sin * planX + cos * planZ));
  return THREE.MathUtils.smoothstep(clear, 0, DOORWAY);
}

/** Share of the way from the camera to a point that lies out of doors, for what the weather puts in the air. */
export function outdoorShareNode(toPoint) {
  const { placement, extent } = indoorShelter;
  const across = (v) => vec2(placement.z.mul(v.x).add(placement.w.mul(v.z)), placement.w.mul(v.x).sub(placement.z.mul(v.z)));
  const eye = across(cameraPosition.sub(vec3(placement.x, 0, placement.y))), way = across(toPoint);
  const walls = extent.xy.sub(eye.mul(way.sign())).div(way.abs().max(1e-4)), roof = extent.z.sub(cameraPosition.y).div(toPoint.y.max(1e-4));
  return walls.x.min(walls.y).min(roof).clamp(0, 1).mul(extent.w).oneMinus();
}

/** 1 at a render-space point out of doors, 0 inside the building round the viewer. */
export function outdoorsNode(point) {
  return insideShelterNode(point, indoorShelter.placement, indoorShelter.extent).oneMinus();
}
