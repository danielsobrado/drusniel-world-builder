import * as THREE from 'three';
import {
  attribute, clamp, float, materialColor, materialNormal, materialRoughness, mix, normalGeometry,
  normalWorldGeometry, positionGeometry, positionWorld, smoothstep, vec3,
} from 'three/tsl';
import { frameUniform } from '../../../../render/FrameUniforms.js';
import { NOISE, planarNoise } from '../../../locations/materials/locationNoise.js';
import { buildingShadeEmission, pavingBounceGain, pavingFillGain } from '../../../stylized/forest/foliageLight.js';
import { blendCoat } from '../../../../render/materials/surfaceLayers/PbrCoatBlend.js';
import { snowCoat } from '../../../stylized/surfaceCoatings/SnowCoat.js';
import { surfaceCoatings } from '../../../stylized/surfaceCoatings/SurfaceCoatingConfig.js';
import { snowLightUniforms } from '../../../stylized/sky/skyLight.js';
import { stormSnowCoverUniform } from '../../../weather/storm/stormGroundUniforms.js';
import { publishCoatCoverage } from '../../../stylized/surfaceCoatings/CoatCoverage.js';

/** Families that hold snow: everything solid. Glass and the dark recesses behind openings do not. */
const SNOWY_SLOTS = Object.freeze(new Set(['roof', 'stone', 'wood', 'mortar', 'metal']));
const SNOW = vec3(0.95, 0.96, 0.98);
/** Snow in a crease or on a narrow ledge settles a little bluer and darker. */
const SNOW_SHADE = vec3(0.8, 0.85, 0.93);
/**
 * Where snow takes hold, by how far a face turns up. Roofs hold it far steeper
 * than ledges do: at the ledge band a 45-50 degree roof only caught a grey film
 * through which every slate still showed.
 */
const HOLD = Object.freeze({ roof: [0.18, 0.42], other: [0.42, 0.68] });
/** How far up the hold band climbs as snow thins: a light fall lies only on the flattest faces. */
const THIN_LIFT = 0.45;
/** Snow's roughness when the snow coat is off. */
const PLAIN_ROUGHNESS = 0.62;

/** The two noises that break a cap's edge, each in noise units a metre: drifts, and the grit within them. */
const DRIFT = Object.freeze({ kind: NOISE.patch, scale: 0.9 });
const FINE = Object.freeze({ kind: NOISE.fbm, scale: 5.3 });
/** From render space to the world, short of whole tiles of each noise: xy for the drifts, zw for the grit. */
const snowOrigin = frameUniform(new THREE.Vector4());

/**
 * Once a frame: where render space lies in the world (`{ x, z }`), so that snow keeps its edge wherever the player came
 * from. Whole tiles are taken off here, in doubles; far out a shader's floats would step by centimetres.
 */
export function placeSettlementSnow(origin) {
  const [drift, fine] = [DRIFT, FINE].map(({ kind, scale }) => kind.span / scale);
  snowOrigin.value.set(origin.x % drift, origin.z % drift, origin.x % fine, origin.z % fine);
}

/** One of those noises at a point of the town, 0..1. */
const edgeNoise = ({ kind, scale }, origin) => planarNoise(kind, positionWorld.xz.add(origin).mul(scale)).mul(0.5).add(0.5);

/** How much snow a town holds, 0..1: what always lies in its biome, or what the last storm laid, whichever is more. */
export const townSnowAmount = (biomeSnow) => clamp(float(biomeSnow).mul(1.4).max(stormSnowCoverUniform), 0, 1);

/** Snow's own colour before light: bluer and darker where `open` (0..1) is low. */
export const townSnowColour = (open) => mix(SNOW_SHADE, SNOW, open).mul(snowLightUniforms.brightness.max(0.84));

/**
 * Snow lying on a town in snow country: every face turned up — roofs, ledges,
 * beams, rails, sills — carries a soft-edged cap, as Community Shaders' snow
 * cover lays it over Skyrim's towns. How much snow is the instance's own
 * (`instanceBiomeLook.w`, the biome's ground snow at the town), so one pooled
 * variant stands bare in a meadow town and snowed-in on the tundra. Less snow
 * covers fewer faces, each fully, rather than every face in a grey film.
 *
 * Faces turned down get none, so eaves, porch roofs and overhangs shelter what
 * is under them for free; vertical walls keep only a dusting in their relief.
 * The cap is the terrain's snow-grain coat (SnowCoat): its own grain, cavities,
 * roughness and normals over the slates, stones and beams beneath.
 *
 * @param {object} material a graded workshop material
 * @param {string} slot its material family
 * @param {object} [settings]
 * @param {object} [options]
 * @param {object} [options.biomeSnow] the snow that always lies there, where it is not the instance's
 * @param {boolean} [options.skyLit] whether its snow lies open to the sky, as a street's does
 */
export function snowSettlementMaterial(material, slot, settings = surfaceCoatings(), { biomeSnow = null, skyLit = slot === 'roof' } = {}) {
  if (!SNOWY_SLOTS.has(slot)) return;
  const amount = townSnowAmount(biomeSnow ?? attribute('instanceBiomeLook', 'vec4').w);
  // Broken edge: snow thins first where a face tips toward vertical, in drifts.
  const drift = edgeNoise(DRIFT, snowOrigin.xy);
  const fine = edgeNoise(FINE, snowOrigin.zw);
  // The geometric normal: a slate's or a stone's normal-map bump must not speckle the cap.
  const facing = normalWorldGeometry.y;
  const up = facing.add(drift.sub(0.5).mul(0.35)).add(fine.sub(0.5).mul(0.12));
  const [from, to] = HOLD[slot] ?? HOLD.other;
  const lift = amount.oneMinus().mul(THIN_LIFT);
  const cover = smoothstep(lift.add(from), lift.add(to), up).mul(smoothstep(0, 0.12, amount)).toVar('settlementSnow');
  const coat = snowCoat(positionGeometry, normalGeometry, cover, settings);
  const shadeFill = mix(snowLightUniforms.shadeTint, vec3(1, 1, 1), smoothstep(from, to + 0.3, facing));
  const snow = townSnowColour(smoothstep(from, to + 0.3, facing).mul(fine.mul(0.25).add(0.75)))
    .mul(shadeFill)
    .mul(coat?.tint ?? vec3(1));
  const snowRoughness = settings.snow.enabled ? float(settings.snow.roughness).add(coat?.roughness ?? 0) : PLAIN_ROUGHNESS;
  const metal = Boolean(material.metalnessNode || material.metalness > 0);
  const baseNormal = material.normalNode ?? materialNormal;
  const surface = blendCoat({
    color: material.colorNode ?? materialColor,
    roughness: material.roughnessNode ?? materialRoughness,
    metalness: metal ? material.metalnessNode ?? float(material.metalness) : undefined,
    normal: baseNormal,
  }, { color: snow, roughness: snowRoughness, metalness: float(0), normal: coat?.normal() }, cover);
  material.colorNode = surface.color;
  material.roughnessNode = surface.roughness;
  if (metal) material.metalnessNode = surface.metalness;
  if (surface.normal !== baseNormal) material.normalNode = surface.normal;
  publishCoatCoverage(material, { snow: cover });
  // Restrain heavy stone/timber sky-fill bounce where bright snow covers roofs and ledges.
  if (skyLit) {
    // Snow on a roof has the sky's light, as on the street and on the blanket of a near roof (TownSnowMaterial).
    material.emissiveNode = mix(material.emissiveNode ?? vec3(0), buildingShadeEmission(snow, { fill: pavingFillGain(), bounce: pavingBounceGain() }), cover);
  } else if (material.emissiveNode) material.emissiveNode = material.emissiveNode.mul(mix(float(1), float(0.28), cover));
}
