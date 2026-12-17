import * as THREE from 'three/webgpu';
import { attribute, cameraPosition, clamp, dot, length, max, mix, normalize, positionGeometry, positionWorld, smoothstep, uv, varying, vec3, vec4 } from 'three/tsl';
import { personNodes } from '../../people/personNodes.js';
import { locationLight } from '../materials/LocationShading.js';

/** Cloth and skin beside the stone round them, whose maps are darker than its tint; and how soon bright light levels off. */
const DEPTH = 0.5, KNEE = 0.3, WRAP = 0.3;
/** How bright the lamps leave the side turned from them, and what they add to the side turned to them. */
const LAMP_AWAY = 0.16, LAMP_TOWARD = 0.95;
const SHADOW = Object.freeze({ width: 0.34, strength: 0.5, over: 0.025 });

/**
 * People inside a location. No lamp of the scene reaches them, so each carries the light baked where they stand:
 * `light` is the lamps' colour and how much of the sun is seen, the fourth number of `trim` the share of the sky, and
 * those of `hair` and `skin` the way to the lamps along x and z.
 */
export function createResidentMaterial() {
  const material = new THREE.MeshBasicNodeMaterial({ name: 'location-residents', fog: true, alphaTest: 0.5 });
  const { position, normal, albedo, shown, hollow } = personNodes(), { day } = locationLight, lamps = attribute('light', 'vec4');
  material.positionNode = position;
  material.opacityNode = shown;
  const up = normal.y.mul(0.5).add(0.5), toCarried = locationLight.carriedPosition.sub(positionWorld), away = length(toCarried);
  const carried = locationLight.carriedColor.mul(clamp(away.div(max(locationLight.carriedRange, 1e-3)).oneMinus(), 0, 1).pow(2));
  const lampX = attribute('hair', 'vec4').w, lampZ = attribute('skin', 'vec4').w, toLamps = varying(vec3(lampX, lampX.mul(lampX).add(lampZ.mul(lampZ)).oneMinus().max(0).sqrt(), lampZ));
  const light = mix(locationLight.ambientDown, locationLight.ambientUp, up)
    .add(varying(lamps.rgb).mul(dot(normal, toLamps).mul(0.5).add(0.5).pow(2).mul(LAMP_TOWARD).add(LAMP_AWAY)))
    .add(day.sky.mul(varying(attribute('trim', 'vec4').w)).mul(up.mul(0.75).add(0.35)))
    .add(day.sun.mul(varying(lamps.w)).mul(clamp(dot(normal, day.sunDirection).add(WRAP).div(1 + WRAP), 0, 1)))
    .add(carried.mul(clamp(dot(normal, toCarried.div(max(away, 1e-3))).add(WRAP), 0, 1)));
  const level = light.div(dot(light, vec3(0.2126, 0.7152, 0.0722)).mul(KNEE).add(1));
  const edge = clamp(dot(normal, normalize(cameraPosition.sub(positionWorld))), 0, 1).mul(0.25).add(0.75);
  material.colorNode = vec4(albedo.mul(level).mul(edge).mul(hollow).mul(DEPTH), 1);
  return material;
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
