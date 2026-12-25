import * as THREE from 'three/webgpu';
import { attribute, clamp, dot, float, max, mix, normalize, positionWorld, pow, smoothstep, vec3 } from 'three/tsl';
import { REFLECTION_CLASSES, assignMaterialData } from '../../../render/postprocessing/PostProcessingMaterialData.js';
import { bakedDirection, bakedLight, bakedShade, geometryNormal, viewDirection } from './LocationShading.js';
import { NOISE, locationNoise } from './locationNoise.js';

/**
 * The flesh of Umbra'kor's fungi: it gives off the light painted on it (`tint`), and also takes the light of the
 * place, so that a stem or a cap in a lit street has a lit and a dark side instead of standing there as a flat shape.
 */
export function createFungusMaterial() {
  const material = new THREE.MeshBasicNodeMaterial({ name: 'location-fungus', fog: true });
  const own = attribute('tint', 'vec3');
  const peak = max(own.x, max(own.y, own.z));
  const facing = clamp(dot(geometryNormal, viewDirection).abs(), 0, 1);

  // Fibres run up and down the flesh; pores and freckles lie over them.
  const fibre = locationNoise(NOISE.fbm, positionWorld.mul(vec3(34, 5, 34)));
  const freckle = smoothstep(0.22, 0.46, locationNoise(NOISE.mottle, positionWorld.mul(30)));
  const texture = fibre.mul(0.5).add(1).mul(freckle.mul(0.38).oneMinus());

  // Thin flesh lets most light through where one looks along it.
  const through = mix(float(1.18), float(0.78), pow(facing, float(1.3)));
  const hue = own.div(peak.max(1e-4));
  // Its light keeps its colour where it is weak, and only the brightest gills turn pale.
  const glow = own.mul(mix(hue.mul(hue), vec3(1), smoothstep(0.35, 1.1, peak))).mul(texture).mul(through).mul(0.62);

  // Flesh is darkest where it shines least: a crown is deep in colour, a margin thin and pale.
  const flesh = mix(vec3(0.17, 0.14, 0.13), hue.mul(hue).mul(0.24), 0.6).mul(texture).mul(smoothstep(0, 0.5, peak).mul(1.15).add(0.22));
  const wrap = dot(geometryNormal, normalize(bakedDirection.add(vec3(0, 0.05, 0)))).mul(0.45).add(0.6).max(0.08);
  // Lamps stand right among them: their light is held back near its source, or it bleaches the caps.
  const reaching = bakedLight.div(dot(bakedLight, vec3(0.2126, 0.7152, 0.0722)).mul(0.9).add(1));
  const lit = flesh.mul(reaching).mul(wrap).mul(clamp(bakedShade.x, 0, 1));

  material.colorNode = glow.add(lit);
  assignMaterialData(material, { roughness: 0.8, reactive: 0.3, reflectionClass: REFLECTION_CLASSES.NONE, bloomBoost: 0.35 });
  return material;
}
