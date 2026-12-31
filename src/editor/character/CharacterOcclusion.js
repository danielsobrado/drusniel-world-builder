/**
 * Keeps trees from hiding the player.
 *
 * What a tree has between the third-person camera and the character dissolves inside a rod of air along the line
 * between the two, so a trunk against the lens opens as a whole while the crown behind the player stays. After
 * grass-test, which opened leaves only, inside a circle on the screen. Rocks and the ground stay solid.
 *
 * The cut is measured from the view camera, and three.js falls back to `maskNode` in the shadow pass: a part that
 * casts its own shadow needs a `maskShadowNode`. With the cut off (`strength` 0) it is one comparison per fragment.
 */

import * as THREE from 'three';
import {
  interleavedGradientNoise,
  positionView,
  screenCoordinate,
  smoothstep,
  uniform,
  vec2,
} from 'three/tsl';

const center = uniform(new THREE.Vector2(-1e4, -1e4));
/** Pixels to a metre, one metre from the camera. */
const scale = uniform(1);
/** Metres round the line, and the share of them over which the edge fades. */
const radius = uniform(0);
const edge = uniform(1);
const depth = uniform(0);
const strength = uniform(0);
const EDGE_EPSILON = 1e-3;

/** @type {{ radiusHeights: number, edge: number } | null} */
let settings = null;

/** @param {object | null} value `treeHiding` of config/walking-view.yaml; null leaves every tree whole and compiles nothing */
export function configureCharacterOcclusion(value) {
  settings = value;
}

/** Boolean TSL node: true where a fragment should be kept. And it into a `maskNode`. Null while trees stay whole. */
export function characterOcclusionKeep() {
  if (!settings) return null;
  const away = positionView.z.negate();
  const metres = screenCoordinate.xy.sub(center).length().mul(away).div(scale);
  // Keep the edges apart: smoothstep between equal edges is undefined in WGSL, and its NaN discards everything.
  const outer = radius.max(EDGE_EPSILON);
  const inside = smoothstep(outer.mul(edge.oneMinus()), outer, metres).oneMinus();
  // Only in front of the character: within a body's depth of it, or behind, stays.
  const nearEdge = depth.mul(0.8);
  const inFront = smoothstep(nearEdge, depth.mul(0.92).max(nearEdge.add(EDGE_EPSILON)), away).oneMinus();
  const cut = inside.mul(inFront).mul(strength);
  const noise = interleavedGradientNoise(screenCoordinate.xy.add(vec2(17, 5)));
  return strength.lessThanEqual(0).or(noise.greaterThanEqual(cut));
}

const scratch = new THREE.Vector3();
const bufferSize = new THREE.Vector2();

/**
 * Place the window for this frame, or switch it off.
 *
 * @param {object} options
 * @param {{ getDrawingBufferSize(target: THREE.Vector2): THREE.Vector2 }} options.renderer
 * @param {THREE.PerspectiveCamera | null} options.camera
 * @param {THREE.Vector3 | null} options.target the character's centre, world space
 * @param {number} options.height character height, metres
 * @param {number} [options.pixelScale] scene-pass resolution relative to the drawing buffer
 * @param {boolean} [options.enabled]
 */
export function updateCharacterOcclusion({
  renderer,
  camera,
  target,
  height,
  pixelScale = 1,
  enabled = true,
}) {
  if (!settings || !enabled || !target || !camera || !(height > 0)) {
    strength.value = 0;
    return;
  }
  renderer.getDrawingBufferSize(bufferSize);
  bufferSize.multiplyScalar(pixelScale > 0 ? pixelScale : 1);
  const viewDepth = -scratch.copy(target).applyMatrix4(camera.matrixWorldInverse).z;
  if (!(viewDepth > camera.near)) {
    strength.value = 0;
    return;
  }
  scratch.copy(target).project(camera);
  center.value.set((scratch.x * 0.5 + 0.5) * bufferSize.x, (0.5 - scratch.y * 0.5) * bufferSize.y);
  scale.value = bufferSize.y / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2));
  radius.value = height * settings.radiusHeights;
  edge.value = settings.edge;
  depth.value = viewDepth;
  strength.value = 1;
}

export const characterOcclusionUniforms = Object.freeze({ center, scale, radius, edge, depth, strength });
