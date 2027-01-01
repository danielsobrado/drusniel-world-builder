import { cameraProjectionMatrix, max, modelViewMatrix, normalLocal, positionLocal, transformNormalToView, vec4 } from 'three/tsl';

/** The angle one pixel covers, in radians: half a field of view of 68° over 450 pixels. */
const PIXEL = 1 / 670;
/** The flattest angle, as a sine, at which ground is still seen as ground. */
const FLATTEST = 0.04;

/**
 * Keeps a layer that lies a few centimetres over the ground in front of it, by `pixels` of its own slope as
 * `polygonOffsetFactor` would. That one moves each triangle by its own tilt, so the slabs of one street parted in depth on
 * a hill, and everything that reads depth (contact shade, lamplight) drew the gaps as dark dotted seams. Here the corners
 * move, straight towards the eye: neighbours stay joined, and nothing moves in the picture.
 *
 * @param {import('three/webgpu').NodeMaterial} material of a mesh with smoothed normals
 */
export function layOverGround(material, pixels) {
  const seen = modelViewMatrix.mul(vec4(positionLocal, 1)).xyz;
  const facing = transformNormalToView(normalLocal).normalize().dot(seen.normalize()).abs();
  const nearer = max(facing, FLATTEST).reciprocal().mul(pixels * PIXEL);
  material.vertexNode = cameraProjectionMatrix.mul(vec4(seen.mul(nearer.oneMinus()), 1));
  return material;
}
