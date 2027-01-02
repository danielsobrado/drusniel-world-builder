import { frameUniform } from '../../../render/FrameUniforms.js';
import * as THREE from 'three/webgpu';
import {
  attribute, cameraPosition, clamp, color, cross, dFdx, dFdy, dot, float, length, max, mix, mx_noise_float,
  normalWorld, normalize, positionGeometry, positionWorld, reflect, refract, select, smoothstep, texture,
  varying, vec3,
} from 'three/tsl';
import { skyLightUniforms, snowLightUniforms } from '../sky/skyLight.js';
import { glacierIceBody } from '../GlacierIceShading.js';
import { acquireIceTextures } from './iceTextures.js';

const ICE_F0 = 0.022;
const FROST_COLOR = color('#e8f0f8');

/** Analytic sky + snow-bounce color along a reflected direction (zero viewport copy!). */
function analyticEnvColor(dir) {
  const up = clamp(dir.y, -1, 1);
  const skyGrad = mix(vec3(0.56, 0.74, 0.90), vec3(0.18, 0.42, 0.76), smoothstep(0, 0.75, up));
  const snowBounce = vec3(0.42, 0.60, 0.78).mul(snowLightUniforms.brightness);
  return mix(snowBounce, skyGrad, smoothstep(-0.18, 0.14, up))
    .mul(skyLightUniforms.reflectionTint)
    .mul(skyLightUniforms.brightness);
}

/**
 * The ice of a serac before its frost: the ground's own glacier ice (`glacierIceBody`), weathered grey-white, blue where
 * `hollow` (0..1) cuts into it, and lit through there toward a low sun (`through`, 0..1). `light` is what falls on the face.
 */
export function seracIce(hollow, ndv, light, through) {
  const { crust, clear, color: body } = glacierIceBody(mix(float(0.3), float(-0.45), hollow), ndv);
  return body.mul(light).add(clear.mul(skyLightUniforms.sunColor).mul(through).mul(crust.oneMinus()).mul(0.8));
}

/**
 * Broken glacier ice: seracs and fallen blocks, worn with a little of their facets left, a frosted snow collar and drifted ledges.
 * Solid, as ice full of air is: seen through, they were blue glass.
 */
export function createGlacierSeracMaterial({ sunDirection = null } = {}) {
  const { detail } = acquireIceTextures();
  const material = new THREE.MeshBasicNodeMaterial({
    name: 'glacier-serac-crystal',
  });

  const height01 = varying(attribute('seracHeight01', 'float'));
  const seed = varying(attribute('instanceSeed', 'float'));
  const world = positionWorld.toVar();
  const view = normalize(cameraPosition.sub(world)).toVar();
  const sun = sunDirection
    ? normalize(frameUniform(sunDirection))
    : vec3(0.35, 0.72, 0.45).normalize();

  // Worn ice keeps the block's own normal; a trace of the facet keeps it chipped; more shows the mesh.
  const facetCross = cross(dFdx(world), dFdy(world));
  const facetLen = length(facetCross);
  const rawN = select(facetLen.greaterThan(1e-6), facetCross.div(max(facetLen, float(1e-6))), normalize(normalWorld));
  const facet = select(dot(rawN, view).lessThan(0), rawN.negate(), rawN);
  const N = normalize(mix(normalize(normalWorld), facet, 0.1)).toVar();
  const ndv = clamp(dot(N, view), 0.01, 1);
  const ndl = dot(N, sun);

  // Frosted snow base collar (bottom 32%) + drifted snow caps on upward ledges anchor the serac to the glacier.
  // The noise is the block's own: in render space it would move with the floating origin.
  const grain = mx_noise_float(positionGeometry.mul(8).add(seed.mul(19))).mul(0.5).add(0.5);
  const baseFrost = smoothstep(0.04, 0.34, height01).oneMinus().mul(grain.mul(0.45).add(0.55));
  const topCap = smoothstep(0.56, 0.84, normalWorld.y.add(grain.sub(0.5).mul(0.28))).mul(0.92);
  const frost = clamp(max(baseFrost, topCap), 0, 1).toVar();

  // Cracks and veins slide behind the facet; some faces broke fresh and are clear, most are weathered.
  const inward = refract(view.negate(), N, 1 / 1.31);
  const cracks = texture(detail, positionGeometry.xz.mul(1.8).add(inward.xz.mul(0.24))).b;
  const veins = texture(detail, positionGeometry.xy.mul(1.5).add(inward.xy.mul(0.2))).r;
  const fresh = smoothstep(0.55, 1, dot(N, vec3(5.3, 3.1, 4.7)).add(seed.mul(6.28)).sin());
  const hollow = clamp(max(smoothstep(0.25, 0.7, cracks), veins.mul(0.6)).add(fresh.mul(0.7))
    .add(height01.oneMinus().mul(0.3)).sub(grain.mul(0.3)), 0, 1).toVar();

  // A little wrap, as light scatters in ice and snow, and the terrain snow's cool shade: facets must still part.
  const wrapDiff = max(ndl.add(0.2).div(1.2), float(0));
  const light = skyLightUniforms.sunColor.mul(wrapDiff)
    .add(snowLightUniforms.shadeTint.mul(skyLightUniforms.brightness).mul(0.72))
    .mul(snowLightUniforms.brightness.max(0.85)).toVar();
  const transDir = normalize(sun.add(N.mul(0.42)));
  const through = clamp(dot(view, transDir.negate()), 0, 1).pow(2.4);
  const ice = seracIce(hollow, ndv, light, through);
  let col = mix(ice, FROST_COLOR.mul(light), frost.mul(0.95));

  // Fresnel mirror reflection + crisp sun facet glint.
  const fresnel = float(ICE_F0).add(float(1 - ICE_F0).mul(ndv.oneMinus().pow(5)));
  col = mix(col, analyticEnvColor(reflect(view.negate(), N)), fresnel.mul(frost.mul(0.8).oneMinus()).mul(0.85));
  const halfRaw = view.add(sun);
  const halfDir = halfRaw.div(max(length(halfRaw), float(1e-5)));
  const spec = clamp(dot(N, halfDir), 0, 1).pow(mix(float(160), float(24), frost)).mul(max(ndl, float(0)).smoothstep(0, 0.15));
  col = col.add(skyLightUniforms.sunColor.mul(spec).mul(frost.mul(0.8).oneMinus()).mul(1.65));

  material.colorNode = col;
  return material;
}
