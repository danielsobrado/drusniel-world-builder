import * as THREE from 'three/webgpu';
import { attribute, clamp, dot, float, max, mix, normalize, positionWorld, pow, reflect, refract, sin, smoothstep, time, vec3 } from 'three/tsl';
import { REFLECTION_CLASSES, assignMaterialData } from '../../../render/postprocessing/PostProcessingMaterialData.js';
import { geometryNormal, viewDirection } from './LocationShading.js';
import { NOISE, locationNoise } from './locationNoise.js';

/**
 * Crystal that shines by itself. Opaque and unlit, so it costs no copy of the frame and no light bake; what makes
 * it read as crystal is drawn from the view: each facet throws a different share of the light, veils and planes
 * of fracture lie at two depths and slide behind the facet as one walks by, and the edges turn pale.
 *
 * `tint` is the colour and strength of the light at the vertex (crystalDruse paints it).
 */

/** Metres into the crystal at which the veils and the fractures lie. */
const VEIL_DEPTH = 0.09, FRACTURE_DEPTH = 0.035;
const LUMA = vec3(0.299, 0.587, 0.114);
/** Where the sheen on the facets comes from: high and to one side, as from the void above a city. */
const SHEEN_FROM = normalize(vec3(0.38, 0.82, 0.42));

export function createGlowCrystalMaterial() {
  const material = new THREE.MeshBasicNodeMaterial({ name: 'location-crystal', fog: true });
  const light = attribute('tint', 'vec3');
  const strength = dot(light, LUMA);
  const facing = clamp(dot(geometryNormal, viewDirection), 0, 1);

  const into = refract(viewDirection.negate(), geometryNormal, 1 / 1.55);
  const veil = smoothstep(-0.32, 0.42, locationNoise(NOISE.patch, positionWorld.add(into.mul(VEIL_DEPTH)).mul(vec3(7, 3.2, 7))));
  const fracture = smoothstep(0.2, 0.5, locationNoise(NOISE.mottle, positionWorld.add(into.mul(FRACTURE_DEPTH)).mul(vec3(11, 4, 11))));

  const facet = dot(geometryNormal, SHEEN_FROM).mul(0.34).add(0.72);
  // Deep where one looks a long way in, so that the colour is richest between the veils.
  const deep = pow(max(light, vec3(1e-4)), vec3(1.45)).mul(0.5);
  const body = mix(deep, light, veil.mul(0.75).add(0.12)).mul(facet);

  const pale = mix(light, vec3(strength), 0.55);
  const edge = pow(facing.oneMinus(), float(2.6)).mul(0.85);
  const sheen = pow(clamp(dot(reflect(viewDirection.negate(), geometryNormal), SHEEN_FROM), 0, 1), float(24)).mul(0.7);
  const breath = sin(time.mul(0.7).add(positionWorld.x.mul(0.9)).add(positionWorld.z.mul(0.7))).mul(0.06).add(1);

  material.colorNode = body.add(pale.mul(fracture.mul(0.5).add(edge).add(sheen))).mul(breath);
  assignMaterialData(material, { roughness: 0.25, reactive: 0.4, reflectionClass: REFLECTION_CLASSES.NONE, bloomBoost: 0.6 });
  return material;
}
