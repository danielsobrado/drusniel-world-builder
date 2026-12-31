import * as THREE from 'three/webgpu';
import { attribute, dot, float, fract, normalView, positionLocal, screenCoordinate, smoothstep, step, vec2, vec3 } from 'three/tsl';
import { orientedScreenDitherThreshold } from '../lod/screenDither.js';

/**
 * A crown's sun shadow as one simple shape: a smooth ellipsoid fitted inside the
 * crown's leaves, whose rim thins out so the filtered shadow fades instead of
 * ending on a line. The leaf cards themselves no longer cast: their cutouts drew
 * every leaf and gap onto the ground as hard, ragged patches.
 *
 * The caster draws only in the shadow pass. In the colour pass its vertices
 * collapse onto one point (`positionNode`), so the rasteriser drops every
 * triangle before any fragment runs; the shadow pass takes the real shape
 * through `castShadowPositionNode`.
 */
export const CROWN_SHADOW_SHAPE = Object.freeze({
  /** Share of the leaves' horizontal half-extent the shape fills: outer tips are sparse. */
  horizontalFill: 0.82,
  /** Share of the leaves' vertical half-extent. */
  verticalFill: 0.78,
  /**
   * Light-facing range over which the rim thins, as |N·L| of the shape's surface:
   * below `rimStart` nothing casts, above `rimEnd` everything does. 0.88 feathers
   * nearly the outer half of the oval's radius into a soft blurred penumbra.
   */
  rimStart: 0.06,
  rimEnd: 0.88,
});

const SEGMENTS = Object.freeze({ width: 8, height: 6 });

/** Leaf bounds of a prototype in its own space, or null if it has no leaves. */
export function crownLeafBounds(parts) {
  const bounds = new THREE.Box3().makeEmpty();
  for (const part of parts) {
    if (part.kind !== 'leaf' || !part.geometry) continue;
    if (!part.geometry.boundingBox) part.geometry.computeBoundingBox();
    bounds.union(part.geometry.boundingBox);
  }
  return bounds.isEmpty() ? null : bounds;
}

/** Ellipsoid geometry fitted inside the leaf bounds, with normals of the scaled shape. */
export function createCrownShadowGeometry(bounds, shape = CROWN_SHADOW_SHAPE) {
  const size = bounds.getSize(new THREE.Vector3());
  const center = bounds.getCenter(new THREE.Vector3());
  const geometry = new THREE.SphereGeometry(1, SEGMENTS.width, SEGMENTS.height);
  geometry.deleteAttribute('uv');
  geometry.scale(
    Math.max(size.x * 0.5 * shape.horizontalFill, 0.05),
    Math.max(size.y * 0.5 * shape.verticalFill, 0.05),
    Math.max(size.z * 0.5 * shape.horizontalFill, 0.05),
  );
  geometry.translate(center.x, center.y, center.z);
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}

/** Interleaved-gradient noise in shadow-map texels: even enough for PCF to smooth into a gradient. */
function shadowTexelNoise() {
  return fract(float(52.9829189).mul(fract(dot(screenCoordinate.xy, vec2(0.06711056, 0.00583715)))));
}

export function createCrownShadowMaterial(shape = CROWN_SHADOW_SHAPE) {
  const material = new THREE.MeshBasicNodeMaterial({ name: 'crown-shadow-caster' });
  material.colorWrite = false;
  material.depthWrite = false;
  material.positionNode = vec3(0, 0, 0);
  material.castShadowPositionNode = positionLocal.xyz;
  // In the shadow pass the view is the sun's, so |N·V| is how squarely the
  // surface faces the light: 1 at the shadow's middle, 0 at its edge.
  const facing = normalView.z.abs();
  const density = smoothstep(shape.rimStart, shape.rimEnd, facing);
  const dither = attribute('instanceDither', 'vec3');
  // The tree's LOD fade, as its leaves had it.
  const fades = step(orientedScreenDitherThreshold(dither.y, dither.x), dither.x.abs());
  // A felled tree (morphology height 0) casts nothing.
  const alive = attribute('instanceMorphology', 'vec3').y.greaterThan(0);
  material.maskShadowNode = shadowTexelNoise().lessThan(density).and(fades.greaterThan(0.5)).and(alive);
  // The pools leave it alone: a lazy pool rebuilds from the same part, and the view disposes it.
  material.userData.sharedInstanceMaterial = true;
  return material;
}

/**
 * The prototype's parts with a crown-shadow caster appended, or the parts
 * unchanged if the prototype has no leaves. `owned` collects the geometry and
 * material made, for the caller to dispose.
 */
export function withCrownShadowCaster(parts, owned) {
  const bounds = crownLeafBounds(parts);
  if (!bounds) return parts;
  const material = createCrownShadowMaterial();
  const geometry = createCrownShadowGeometry(bounds);
  owned.push(material, geometry);
  return [...parts, { kind: 'crownShadow', geometry, material, instanceMaterial: material }];
}
