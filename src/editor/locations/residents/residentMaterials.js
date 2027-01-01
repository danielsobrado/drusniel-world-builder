import * as THREE from 'three/webgpu';
import { attribute, length, positionGeometry, smoothstep, uv, varying, vec3 } from 'three/tsl';
import { speckled } from '../../people/personNodes.js';
import { residentLight } from './residentLight.js';

const SHADOW = Object.freeze({ width: 0.34, strength: 0.5, over: 0.025 });

/**
 * People inside a location, as `lighting` of their crowd. No lamp of the scene reaches them, so each carries the light baked
 * where they stand, as eight numbers in the order `LibraryFigures` writes them.
 */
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
