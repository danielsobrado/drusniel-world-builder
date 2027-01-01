import { finiteLobe } from '../../materials/FiniteLight.js';
import { lampColumn } from '../../materials/IndoorScattering.js';
import { DAY_RANGE } from '../gen/DayBake.js';
import { antialiasSpecularRoughness } from '../../materials/TerrainMaterialSurfaceGradientNodes.js';
import * as THREE from 'three/webgpu';
import {
  abs, attribute, cameraPosition, clamp, cross, dFdx, dFdy, dot, float, length, max, mix, normalWorldGeometry,
  normalize, positionWorld, pow, reflect, sign, smoothstep, texture, uniform, vec3,
} from 'three/tsl';

/**
 * Lighting shared by every material inside a location.
 *
 * Nothing here is a scene light. Lamps are baked into the vertices
 * (`gen/LightBake.js`), the cavern's bounce is a two-colour ambient, and the
 * walker carries one virtual lamp so normal maps and wet or icy highlights move
 * as they do. Under an open sky that follows the world's (`LocationDaylight`) the sun and the sky are live too, through
 * what `gen/DayBake.js` says each vertex sees of them. One location is active at a time, so the uniforms are module state.
 */
export const MAX_DYNAMIC_LIGHTS = 4;
export const indoorOpticsEnabled = new URLSearchParams(globalThis.location?.search).get('indoorOptics') !== '0';

const createDynamicLightSlot = () => ({
  position: uniform(new THREE.Vector3()),
  color: uniform(new THREE.Color(0x000000)),
  // x: range (metres), y: soft source radius (metres)
  params: uniform(new THREE.Vector3(1, 1, 0)),
});

export const locationLight = {
  ambientUp: uniform(new THREE.Color(0x0a0c10)),
  ambientDown: uniform(new THREE.Color(0x050506)),
  carriedPosition: uniform(new THREE.Vector3()),
  carriedColor: uniform(new THREE.Color(0x000000)),
  carriedRange: uniform(9),
  scatter: uniform(0),
  emitterRadius: uniform(0),
  dynamicLights: Array.from({ length: MAX_DYNAMIC_LIGHTS }, createDynamicLightSlot),
  /** 1 while the walker stands under open sky, 0 under a roof: weather does not fall indoors. */
  outdoors: uniform(1),
  /** The light of the hour, written by `LocationDaylight`. Colours include their strength. */
  day: {
    sunDirection: uniform(new THREE.Vector3(0, 1, 0)),
    sun: uniform(new THREE.Color(0x000000)),
    sky: uniform(new THREE.Color(0x000000)),
    bounce: uniform(new THREE.Color(0x000000)),
    /** How much each baked place of the sun counts now. */
    sunsA: uniform(new THREE.Vector4()),
    sunsB: uniform(new THREE.Vector4()),
    /** The sky beside noon's, for what daylight does in the air. */
    beam: uniform(new THREE.Color(0xffffff)),
  },
};

export const viewDirection = normalize(cameraPosition.sub(positionWorld));
export const geometryNormal = normalize(normalWorldGeometry);
export const bakedLight = attribute('bakeLight', 'vec3');
export const bakedDirection = attribute('bakeDir', 'vec3');
/** x: ambient occlusion, y: metres of solid behind the surface, z: open to the sky, w: 3D seam clearance (see `gen/LightBake.js`). */
export const bakedShade = attribute('bakeShade', 'vec4');

/** How far a face's own relief turns it to or from the sky. */
const SKY_RELIEF = 0.45;

/** The sunlight that gets to a surface at this hour, before it is asked which way it faces. */
export function sunReaching() {
  const { day } = locationLight;
  return day.sun.mul(dot(attribute('daySunA', 'vec4'), day.sunsA).add(dot(attribute('daySunB', 'vec4'), day.sunsB)));
}

/** What the sun and the sky bring to a surface at this hour, by its own normal. */
function dayLight(normal, wrapped) {
  const { day } = locationLight, share = attribute('daySky', 'vec4'), sun = sunReaching();
  const relief = clamp(normal.y.sub(geometryNormal.y).mul(SKY_RELIEF).add(1), 0.5, 1.4);
  return {
    sun,
    diffuse: sun.mul(wrapped(normal, day.sunDirection))
      .add(day.sky.mul(share.x.mul(share.x).mul(DAY_RANGE)).mul(relief))
      .add(day.bounce.mul(share.y.mul(share.y).mul(DAY_RANGE))),
  };
}

const BAKED_LUMA = vec3(0.2126, 0.7152, 0.0722);
const LAMP_VISIBILITY = 0.12;
const CARRIED_ROLLOFF = 0.55;
/** How soon the light on a surface levels off. */
const DIRECT_ROLLOFF = 0.16;

/** The walker's lamp at `distance`, before what the place's own light takes off it. */
export function carriedReach(distance) {
  const fade = clamp(float(1).sub(pow(distance.div(max(locationLight.carriedRange, 1e-3)), 2)), 0, 1);
  return locationLight.carriedColor.mul(fade.mul(fade)).div(distance.mul(distance).mul(0.18).add(1));
}

/** `luma` of direct light as it is drawn. */
export const levelledLuma = (luma) => luma.div(luma.mul(DIRECT_ROLLOFF).add(1));

/** The animated lamps reinforce their shadowed bake. Keep the carried lamp strongest between light pools. */
export function localLampResponse(localAO, daylight = null, baked = bakedLight) {
  const energy = dot(baked, BAKED_LUMA), lit = daylight ? energy.add(dot(daylight, BAKED_LUMA)) : energy;
  return {
    practical: localAO.mul(smoothstep(0, LAMP_VISIBILITY, energy)),
    carried: localAO.div(lit.mul(CARRIED_ROLLOFF).add(1)),
  };
}

export function practicalLight(slot, visibility) {
  const toLamp = slot.position.sub(positionWorld);
  const distSq = dot(toLamp, toLamp);
  const direction = toLamp.div(distSq.max(1e-6).sqrt());
  const range = max(slot.params.x, 1e-3);
  const radius = max(slot.params.y, 0.75);
  const fade = distSq.div(range.mul(range)).oneMinus().max(0);
  const scaled = distSq.div(radius.mul(radius));
  const core = float(0.60).div(scaled.add(1));
  const scatter = float(0.40).div(scaled.div(2.4 ** 2).add(1));
  return { direction, radiance: slot.color.mul(fade.mul(fade)).mul(core.add(scatter)).mul(visibility) };
}

export function carriedAir(radiance) {
  if (!indoorOpticsEnabled) return radiance;
  const ray = positionWorld.sub(cameraPosition);
  const offset = locationLight.carriedPosition.sub(cameraPosition);
  const column = lampColumn(ray, offset, locationLight.carriedRange);
  const depth = column.mul(locationLight.scatter);
  const transmission = depth.negate().exp();
  return mix(locationLight.carriedColor, radiance, transmission);
}

/** Projection weights for world-space texturing; `sharpness` narrows the seams. */
export function triplanarWeights(normal, sharpness = 5) {
  const weights = pow(abs(normal), vec3(sharpness));
  return weights.div(weights.x.add(weights.y).add(weights.z));
}

export function triplanarSample(map, point, weights, scale) {
  const p = point.mul(scale);
  return texture(map, p.zy).mul(weights.x).add(texture(map, p.xz).mul(weights.y)).add(texture(map, p.xy).mul(weights.z));
}

/** Seen along a surface, its dents hide one another: the share of their relief that is left, and how soon it goes. */
const GRAZED = Object.freeze({ least: 0.15, until: 0.6 });

/** World-space normal from a tangent-space map projected on three axes. */
export function triplanarNormal(map, point, normal, weights, scale, strength) {
  const p = point.mul(scale);
  const tx = texture(map, p.zy).xy.mul(2).sub(1).mul(weights.x);
  const ty = texture(map, p.xz).xy.mul(2).sub(1).mul(weights.y);
  const tz = texture(map, p.xy).xy.mul(2).sub(1).mul(weights.z);
  const bend = vec3(ty.x.add(tz.x), tx.y.add(tz.y), tx.x.add(ty.y));
  const seen = smoothstep(0, GRAZED.until, abs(dot(normal, viewDirection))).mul(1 - GRAZED.least).add(GRAZED.least);
  return normalize(normal.add(bend.mul(strength).mul(seen)));
}

/** Tilts `normal` by the slope of a procedural `height` field (metres), without a tangent frame. */
export function bumpNormal(normal, height, strength) {
  const dpdx = dFdx(positionWorld), dpdy = dFdy(positionWorld);
  const r1 = cross(dpdy, normal), r2 = cross(normal, dpdx);
  const det = dot(dpdx, r1);
  const absDet = abs(det);
  // Guard degenerate / grazing triangles so dFdx/dFdy never collapses to a black NaN spike.
  const safeWeight = smoothstep(float(1e-7), float(1e-5), absDet);
  const gradient = r1.mul(dFdx(height)).add(r2.mul(dFdy(height))).mul(sign(det));
  const raw = normal.mul(max(absDet, float(1e-6))).sub(gradient.mul(strength).mul(safeWeight));
  return normalize(raw.add(normal.mul(1e-6)));
}

function highlight(normal, toLight, roughness) {
  const alpha = max(roughness, 0.06);
  const alpha2 = alpha.mul(alpha);
  const shininess = float(2).div(alpha2.mul(alpha2)).sub(2).clamp(2, 900);
  const halfRaw = toLight.add(viewDirection);
  const half = halfRaw.div(max(length(halfRaw), 1e-5));
  return pow(clamp(dot(normal, half), 0, 1), shininess).mul(shininess.add(8).mul(0.04));
}

/**
 * Final colour of a location surface.
 *
 * @param {object} surface
 * @param {Node} surface.albedo
 * @param {Node} surface.normal detail normal in world space
 * @param {Node} surface.roughness
 * @param {Node|number} [surface.f0] reflectance at normal incidence
 * @param {Node|number} [surface.wrap] how far light wraps past the terminator: ~0.1 stone, ~0.9 ice and snow
 * @param {Node} [surface.emissive]
 * @param {Node|number} [surface.sheen] strength of a second, broad highlight: the wet gloss of ice
 * @param {boolean} [surface.daylight] the geometry carries a day bake, and the hour lights it
 */
export function shadeSurface({
  entrance = null, wet = null, wetCoat = 0,
  albedo, normal, roughness, f0 = 0.04, metalness = 0, wrap = 0.12, emissive = vec3(0), sheen = 0, daylight = false,
}) {
  const wrapped = (n, l) => clamp(dot(n, l).add(wrap).div(float(1).add(wrap)), 0, 1);
  const lampsRoughness = antialiasSpecularRoughness(float(roughness), normal).min(1);
  const directionality = length(bakedDirection).min(1);
  const toLight = bakedDirection.div(length(bakedDirection).max(1e-5));
  // The bake shaded the vertex normal; move that to the detail normal where the light had a direction.
  const relight = mix(float(1), clamp(wrapped(normal, toLight).div(max(wrapped(geometryNormal, toLight), 0.22)), 0.35, 1.28),
    directionality);
  const occlusion = clamp(bakedShade.x, 0, 1);
  const seamContact = clamp(float(1).sub(bakedShade.w), 0, 1);
  const seamTight = float(1).sub(seamContact.mul(seamContact).mul(0.45));
  // Keep soft bounced fill & cool ambient legible in recessed corners while grounding pillars, ribs, timbers, and crevices.
  const diffuseAO = mix(float(0.36), float(1), occlusion).mul(seamTight);
  const localAO = mix(float(0.42), float(1), occlusion).mul(seamTight);
  const ambientAO = mix(float(0.44), float(1), occlusion).mul(float(1).sub(seamContact.mul(0.28)));
  const specAO = occlusion.mul(occlusion).mul(float(1).sub(seamContact.mul(0.72)));
  const ambient = mix(locationLight.ambientDown, locationLight.ambientUp, normal.y.mul(0.5).add(0.5)).mul(ambientAO);

  const day = daylight ? dayLight(normal, wrapped) : null;
  const response = localLampResponse(localAO, day?.diffuse);
  const toCarried = locationLight.carriedPosition.sub(positionWorld);
  const carriedDistance = length(toCarried);
  const carriedDirection = toCarried.div(carriedDistance.max(1e-3));
  const carried = carriedReach(carriedDistance).mul(response.carried);

  const metallic = float(metalness);
  const gloss = clamp(float(1).sub(roughness), 0, 1);
  const fresnelBase = mix(vec3(f0), vec3(0.95), metallic);
  const ndotv = clamp(dot(normal, viewDirection), 0, 1);
  const grazing = pow(max(float(1).sub(ndotv), 1e-4), 5);
  // Rough dry stone and timber scatter grazing light instead of producing wet Fresnel streaks.
  const fresnelRoughScale = mix(gloss.mul(gloss), float(1), metallic);
  const fresnelMax = mix(fresnelBase, vec3(1), fresnelRoughScale);
  const fresnel = fresnelBase.add(max(fresnelMax.sub(fresnelBase), vec3(0)).mul(grazing));
  const dielectricSpec = gloss.mul(gloss).mul(mix(float(0.28), float(1), gloss));
  const specResponse = mix(dielectricSpec, gloss, metallic);
  const specTint = mix(vec3(1), albedo, metallic);
  const diffuseAlbedo = albedo.mul(float(1).sub(metallic.mul(0.54)));
  const mirrored = reflect(viewDirection.negate(), normal);
  const reflection = mix(locationLight.ambientDown, locationLight.ambientUp, mirrored.y.mul(0.5).add(0.5))
    .mul(fresnel).mul(specTint).mul(specResponse).mul(specAO).mul(mix(float(0.45), float(2.8), metallic));
  // Kept below 1: past it the lobe's exponent turns negative and a glancing highlight is infinite.
  const broad = clamp(float(roughness).mul(3), 0.4, 0.9);
  const lobes = (toSource) => highlight(normal, toSource, lampsRoughness).add(highlight(normal, toSource, broad).mul(sheen));

  let dynDiffuse = vec3(0);
  let dynSpecular = vec3(0);
  for (const slot of locationLight.dynamicLights) {
    const { direction: dynDir, radiance: dynIrrad } = practicalLight(slot, response.practical);
    const dynSpecFace = clamp(dot(normal, dynDir).add(0.1), 0, 1);
    dynDiffuse = dynDiffuse.add(dynIrrad.mul(wrapped(normal, dynDir)));
    dynSpecular = dynSpecular.add(dynIrrad.mul(dynSpecFace).mul(lobes(dynDir)));
  }

  const bakedSpecFace = clamp(dot(normal, toLight).add(0.1), 0, 1);
  const sunSpecular = day ? day.sun.mul(clamp(dot(normal, locationLight.day.sunDirection).add(0.1), 0, 1)).mul(lobes(locationLight.day.sunDirection)) : vec3(0);
  const radius = locationLight.emitterRadius;
  const lamp = finiteLobe(carriedDirection, viewDirection, normal, lampsRoughness, radius.div(carriedDistance.max(1e-3)));
  const lampFresnel = mix(fresnelBase, vec3(1), dot(carriedDirection, lamp.half).clamp(0, 1).oneMinus().pow(5));
  const lampSpecular = carried.mul(dot(normal, carriedDirection).max(0)).mul(lamp.gain)
    .mul(lampFresnel).mul(specAO).mul(specTint).mul(specResponse);
  const rawSpecular = bakedLight.mul(directionality).mul(bakedSpecFace).mul(lobes(toLight)).add(sunSpecular).mul(specAO)
    .add(indoorOpticsEnabled ? vec3(0) : carried.mul(clamp(dot(normal, carriedDirection).add(0.1), 0, 1))
      .mul(lobes(carriedDirection)).mul(specAO))
    .add(dynSpecular.mul(specAO))
    .mul(fresnel.mul(mix(float(1), float(1.35), metallic)).min(1))
    .mul(specTint)
    .mul(specResponse)
    .add(indoorOpticsEnabled ? lampSpecular : vec3(0));
  const specLuma = dot(rawSpecular, vec3(0.2126, 0.7152, 0.0722));
  const specular = rawSpecular.div(specLuma.mul(0.25).add(1));

  // Soft highlight knee + ACES-friendly desaturation toward warm ivory-amber in bright warm pools.
  const bakedDiffuse = bakedLight.mul(relight);
  const rawDirect = (day ? bakedDiffuse.add(day.diffuse) : bakedDiffuse).mul(diffuseAO)
    .add(carried.mul(wrapped(normal, carriedDirection)))
    .add(dynDiffuse);
  const directLuma = dot(rawDirect, vec3(0.2126, 0.7152, 0.0722));
  const compressedLuma = levelledLuma(directLuma);
  const softDirect = rawDirect.mul(compressedLuma.div(max(directLuma, 1e-4)));
  const warmRatio = clamp(rawDirect.r.sub(rawDirect.b).div(max(directLuma, 0.05)), 0, 1);
  const highlightTarget = mix(vec3(compressedLuma), vec3(compressedLuma).mul(vec3(1.04, 0.99, 0.90)), warmRatio);
  const desatShare = smoothstep(0.65, 3.2, directLuma).mul(0.42);
  const totalDiffuse = ambient.add(mix(softDirect, highlightTarget, desatShare));

  let lit = diffuseAlbedo.mul(totalDiffuse).add(specular).add(reflection);
  const film = wet && wetCoat ? wet.mul(wetCoat) : null;
  if (film) {
    const waterFresnel = mix(float(0.0204), float(1), grazing).mul(film).mul(specAO);
    const sky = mix(locationLight.ambientDown, locationLight.ambientUp, mirrored.y.mul(0.5).add(0.5));
    const coat = antialiasSpecularRoughness(float(0.16), normal);
    const glint = direction => dot(mirrored, direction).clamp(0, 1).pow(float(2).div(coat.mul(coat).max(0.02)));
    const reflected = sky.add(bakedLight.mul(directionality).mul(glint(toLight)))
      .add(carried.mul(glint(carriedDirection)));
    lit = mix(lit, reflected, waterFresnel);
  }
  if (entrance) lit = lit.add(entrance.shade(normal, diffuseAlbedo, film ?? 0, viewDirection));
  return carriedAir(lit.add(emissive));
}

/** The node material every location surface uses: unlit by the scene, fogged by it. */
export function createLocationMaterial(name, colorNode) {
  const material = new THREE.MeshBasicNodeMaterial({ name, fog: true });
  material.colorNode = colorNode;
  return material;
}
