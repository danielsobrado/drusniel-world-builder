import * as THREE from 'three/webgpu';
import { attribute, length, positionGeometry, smoothstep, uv, varying, vec2, vec3, vec4 } from 'three/tsl';
import { personNodes, speckled } from '../../people/personNodes.js';
import { residentLight } from './residentLight.js';

const SHADOW = Object.freeze({ width: 0.34, strength: 0.5, over: 0.025 });

/**
 * People inside a location. No lamp of the scene reaches them, so each carries the light baked where they stand:
 * `light` is the lamps' colour and how much of the sun is seen, the fourth number of `trim` the share of the sky, and
 * those of `hair` and `skin` the way to the lamps along x and z.
 */
export function createResidentMaterial() {
  const material = new THREE.MeshBasicNodeMaterial({ name: 'location-residents', fog: true, alphaTest: 0.5 });
  const { position, normal, albedo, shown, hollow } = personNodes(), lamps = varying(attribute('light', 'vec4'));
  material.positionNode = position;
  material.opacityNode = shown;
  const seen = residentLight({
    albedo: albedo.mul(hollow), normal, lamps: lamps.rgb, sun: lamps.w, sky: varying(attribute('trim', 'vec4').w),
    toward: varying(vec2(attribute('hair', 'vec4').w, attribute('skin', 'vec4').w)),
  });
  material.colorNode = vec4(seen, 1);
  return material;
}

/** The same for people of the library, as `lighting` of their crowd. Their eight numbers are in the order `LibraryFigures` writes them. */
export function libraryResidentLight({ color, emissive, normal, light: [lamps, rest] }) {
  const seen = residentLight({ albedo: color, normal, lamps: lamps.xyz, sun: lamps.w, sky: rest.x, toward: rest.yz });
  return { color: seen.add(emissive), mask: speckled(rest.w).greaterThan(0.5) };
}

/** The dark under somebody's feet: nothing else joins them to a floor whose light is baked. */
export function createResidentShadowMaterial() {
  const material = new THREE.MeshBasicNodeMaterial({ name: 'location-resident-shadow', transparent: true, depthWrite: false, fog: false });
  const place = attribute('place', 'vec4'), width = attribute('cloth', 'vec4').w.mul(SHADOW.width * 2);
  material.positionNode = vec3(positionGeometry.x.mul(width), SHADOW.over, positionGeometry.y.mul(width).negate()).add(place.xyz);
  material.colorNode = vec3(0);
  material.opacityNode = smoothstep(0.08, 0.5, length(uv().sub(0.5))).oneMinus().mul(SHADOW.strength).mul(varying(attribute('pose', 'vec4').w));
  return material;
}
