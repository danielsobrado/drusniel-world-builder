import {
  attribute, cameraPosition, clamp, color, exp, float, length, mix, normalize, positionWorld, refract, saturation,
  smoothstep, vec3, vec4,
} from 'three/tsl';
import { REFLECTION_CLASSES, assignMaterialData } from '../../../render/postprocessing/PostProcessingMaterialData.js';
import { icePath, spectralIce, transmission } from './ice/IceTransmission.js';
import { iceCaustics } from './ice/IceCaustics.js';
import { iceCover, weatheringCrust } from './ice/IceCover.js';
import { iceDepth } from './ice/IceDepth.js';
import { iceGloss } from './ice/IceGloss.js';
import { iceGround } from './ice/IceGround.js';
import { shadeIceSurface } from './ice/IceLighting.js';
import { icePatches } from './ice/IcePatches.js';
import { iceRelief } from './ice/IceRelief.js';
import { iceStrata } from './ice/IceStrata.js';
import { ICE_F0, ICE_IOR } from './ice/IceBrdf.js';
import {
  bakedDirection, bakedLight, bakedShade, createLocationMaterial, geometryNormal, locationLight, triplanarWeights,
  viewDirection,
} from './LocationShading.js';
import { NOISE, locationNoise } from './locationNoise.js';
import { stoneSurface } from './StoneSurface.js';

/**
 * Glacier ice (opaque cavern walls, pillars, crevasse cliffs, frozen floor & blocks).
 *
 * Melt cups with crisp rims (`iceRelief`), great patches of milky, clear and old dark ice (`icePatches`), cracks and
 * bubbles seen on the refracted ray (`iceDepth`), wet floors with gravel frozen in (`iceGround`), and the snow and
 * frost that lie on it (`iceCover`); lit by wet GGX highlights and light scattered through the ice.
 *
 *   surfMask   x rock   y snow (negative where wind scours it off)   z frost   w fracture
 *   surfMask2  x sediment   y bubbles   z polish (melt-smoothed, wet)   w trail (snow packed by feet and runners)
 */

const STRATA_DEPTH = 0.45;
const MIN_PATH = 0.35;
const GRAZE_DEPTH = 0.15;
const DARK_DEPTH = 1.0;
const CREVICE_DEPTH = 1.5;
const BUBBLE_SCATTER = 0.4;
const THROUGH_FROM = 0.4, THROUGH_TO = 0.85;
const DIM_LIGHT = 0.05;
const THIN_FALLOFF = 1.35;
/** Fewer layers than this is the cheap tier, which also goes without the finest cups. */
const FINE_LAYERS = 3;
/** How much paler a thin rim is, and what share of the light a wet foot of wall and old dark ice give back. */
const RIM_PALE = 0.3, FOOT = vec3(0.42, 0.52, 0.62), OLD = vec3(0.5, 0.63, 0.74);
/** Specks that grain every surface close by, noise cycles a metre. */
const SPECKS = 23;

/**
 * @param {string} name
 * @param {object} options
 * @param {object} options.profile resolved `iceProfiles` entry
 * @param {{ structure: Texture, ripple: Texture, snow: object, rock?: object, crystalPack?: Texture }} options.maps texture sets
 * @param {object} [options.stoneProfile] bedrock / moraine layer blended in by `surfMask.x`
 * @param {number} [options.layers] interior samples along the view ray (quality)
 * @param {boolean} [options.masked] whether the mesh carries the vertex masks
 */
export function createGlacierIceMaterial(name, {
  profile,
  maps,
  entrance = null,
  stoneProfile = null,
  layers = 3,
  masked = true,
}) {
  const point = positionWorld;
  const mask = masked ? attribute('surfMask', 'vec4') : vec4(0);
  const mask2 = masked ? attribute('surfMask2', 'vec4') : vec4(0);
  const amount = (channel, base) => clamp(channel.add(base), 0, 1);
  const fracture = amount(mask.w, profile.fracture), sediment = amount(mask2.x, profile.sediment);
  const bubbles = amount(mask2.y, profile.bubbles), polish = amount(mask2.z, profile.polish);
  const occlusion = bakedShade.x, thickness = bakedShade.y, sky = bakedShade.z;
  const [detailNear, detailFar] = profile.detailRange;
  const near = smoothstep(detailFar, detailNear, length(cameraPosition.sub(point)));
  const weights = triplanarWeights(geometryNormal);
  const packMap = maps.crystalPack ?? null;
  const speck = locationNoise(NOISE.grit, point.mul(SPECKS)).mul(near);
  const level = smoothstep(0.72, 0.94, geometryNormal.y);

  const relief = iceRelief({
    ripple: maps.ripple, point, weights, scallop: profile.scallop, near, fine: layers >= FINE_LAYERS,
    smooth: polish.max(level.mul(0.6)),
  });
  let { normal } = relief;
  const into = refract(viewDirection.negate(), normal, 1 / ICE_IOR);
  const absorption = vec3(...profile.absorption);
  const patches = icePatches(point, profile.patches, relief.high);
  const strata = profile.banding ? iceStrata(point.add(into.mul(STRATA_DEPTH)), profile.banding, near) : null;
  const crust = weatheringCrust({ profile, occlusion, sky, rim: relief.high, firn: strata?.firn ?? float(0) });
  const scatter = clamp(patches.milky.mul(0.5).add(strata?.milk ?? 0).add(profile.cloud).add(bubbles.mul(BUBBLE_SCATTER))
    .add(crust), 0, 1);

  const gloss = iceGloss({ normal, f0: ICE_F0, open: sky, reflection: profile.reflection, bakedLight });
  const path = icePath(thickness, normal, into);
  const reach = spectralIce ? path.mul(profile.depthRate) : thickness.mul(profile.depthRate).mul(mix(float(GRAZE_DEPTH), float(1), gloss.facing))
    .mul(occlusion.oneMinus().mul(CREVICE_DEPTH).add(1));
  // Scattering turns light back out of the ice, it does not swallow it: cloudy ice is pale, and only its view through is lost.
  const transmit = exp(absorption.mul(reach.mul(scatter.oneMinus()).add(MIN_PATH)).negate());
  const deep = scatter.oneMinus().mul(exp(reach.div(-DARK_DEPTH)).oneMinus()).mul(relief.high.mul(-RIM_PALE).add(1));
  const body = mix(color(profile.deepColor), color(profile.oldColor), patches.old);
  let albedo = saturation(mix(color(profile.thinColor).mul(transmit), body, deep), profile.saturation)
    .mul(gloss.fresnel.oneMinus());

  // Light that reached the surface through the ice is already its own cyan-blue: the face glows with it.
  const redDeficit = clamp(bakedLight.g.sub(bakedLight.r).div(bakedLight.g.add(DIM_LIGHT)), 0, 1);
  albedo = mix(albedo, color(profile.thinColor), smoothstep(THROUGH_FROM, THROUGH_TO, redDeficit).mul(profile.lightThrough)
    .mul(patches.old.oneMinus()));

  const inside = iceDepth({
    structure: maps.structure, point, into, normal, weights, absorption, layers,
    crackGain: profile.crackGain, fracture, bubbles, scatter, near,
  });
  albedo = albedo.add(color(profile.scatterColor).mul(inside.light)).mul(relief.shade)
    .mul(mix(vec3(1), OLD, patches.old)).mul(mix(vec3(1), FOOT, smoothstep(0.2, 0.85, sediment).mul(level.oneMinus())));

  let roughness = float(profile.roughness).add(speck.mul(0.08)).add(scatter.mul(0.16)).add(relief.high.mul(0.06));
  roughness = mix(roughness, float(0.05), polish);
  const ground = iceGround({ albedo, normal, roughness }, {
    profile: profile.ground, ripple: maps.ripple, point, level, sediment, polish, cloud: inside.cloud, speck, near,
  });
  ({ albedo, normal, roughness } = ground);
  let f0 = float(ICE_F0);
  let wrap = float(0.9);
  let bare = ground.dirt.oneMinus();

  if (stoneProfile && maps.rock) {
    const rock = stoneSurface(stoneProfile, maps.rock, null);
    // The ice ends on the rock in a broken edge, never in an outline.
    const share = smoothstep(0.42, 0.58, mask.x.sub(0.5).mul(3).add(0.5).add(locationNoise(NOISE.fbm, point.mul(1.7)).mul(0.22)).sub(relief.high.sub(0.4).mul(0.3)));
    albedo = mix(albedo, rock.albedo, share);
    normal = normalize(mix(normal, rock.normal, share));
    roughness = mix(roughness, rock.roughness, share);
    f0 = mix(f0, rock.f0, share);
    wrap = mix(wrap, float(0.18), share);
    bare = bare.mul(share.oneMinus());
  }

  const lightDir = normalize(bakedDirection.add(vec3(0, 0.35, 0)));
  const covered = iceCover({ albedo, normal, roughness, wrap, bare }, {
    point, profile, snowMaps: maps.snow, packMap, lightDir,
    frost: amount(mask.z, profile.frost),
    snow: amount(mask.y.add(sky.mul(profile.snowfall)), profile.snow),
    trail: mask2.w, occlusion, sky, near, rim: relief.high, speck, cloud: inside.cloud,
  });

  const finalRoughness = clamp(covered.roughness, 0.045, 1);
  const smooth = finalRoughness.oneMinus().clamp(0, 1);
  const mirrored = gloss.mirrored.mul(smooth.mul(smooth)).mul(occlusion.mul(occlusion)).mul(covered.bare);

  // Thin ice backlit glow + animated refracted glacial caustics + crystalline edge glints.
  const backlight = locationLight.ambientUp.add(locationLight.ambientDown);
  const through = (spectralIce
    ? backlight.mul(transmission(absorption, reach, scatter)).mul(gloss.fresnel.oneMinus()).mul(exp(thickness.mul(-THIN_FALLOFF)))
    : covered.albedo.mul(backlight).mul(exp(thickness.mul(-THIN_FALLOFF))))
    .mul(covered.bare).mul(profile.translucency);
  const caustics = iceCaustics({
    point, normal: covered.normal, packMap, bakedLight, bakedDirection, occlusion,
    bare: covered.bare, near, strength: profile.caustics ?? 0.38,
  });
  const glintEmissive = vec3(0.82, 0.95, 1.0).mul(covered.glint.mul(0.28));

  const clearcoat = clamp(polish.mul(0.65).add(float(profile.gloss ?? 0.3).mul(1.35)), 0, 1);
  const sssStrength = patches.old.mul(-0.7).add(1).mul((profile.translucency ?? 1) * 0.26);
  const iridPhase = locationNoise(NOISE.mottle, point.mul(0.75)).mul(0.5).add(0.5);

  const shaded = shadeIceSurface({
    albedo: covered.albedo,
    normal: covered.normal,
    roughness: finalRoughness,
    f0,
    wrap: covered.wrap,
    clearcoat,
    coatRoughness: 0.05,
    thickness,
    scatter,
    absorption,
    sssStrength,
    iridescence: float(0.14).mul(smooth),
    iridescencePhase: iridPhase,
    emissive: through.add(mirrored).add(caustics).add(glintEmissive),
    bare: covered.bare,
  });

  const radiance = entrance
    ? shaded.add(entrance.shade(covered.normal, covered.albedo, smooth.mul(covered.bare), viewDirection))
    : shaded;
  const material = createLocationMaterial(name, radiance);
  assignMaterialData(material, {
    roughness: profile.roughness ?? 0.14,
    reactive: 0.08,
    reflectionClass: REFLECTION_CLASSES.ICE,
    bloomBoost: 0.10,
  });
  return material;
}
