import * as THREE from 'three';
import { MeshBasicNodeMaterial } from 'three/webgpu';
import {
  abs,
  attribute,
  clamp,
  cos,
  cross,
  dot,
  float,
  floor,
  max,
  min,
  mix,
  mod,
  smoothstep,
  normalize,
  positionGeometry,
  positionWorld,
  sign,
  sin,
  sqrt,
  step,
  texture,
  uv,
  varying,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import { atlasTileUv, sampleRamp } from './atlasNodes.js';
import { sampleParticleNoise } from './ParticleNoiseSampling.js';
import { acquireWorldNoise } from '../../stylized/worldNoise.js';
import { WORLD_NOISE_LAYERS } from '../../stylized/worldNoiseLayout.js';
import { shadeParticleBlend, shadeVfx, shadeVolume } from './VfxLightingUniforms.js';

/**
 * The one particle material. Every sprite — flash, fireball puff, spark,
 * lightning segment, ground ring, smoke — goes through it in one sorted,
 * instanced draw.
 *
 * Blending is premultiplied (One, OneMinusSrcAlpha): a particle's `additive`
 * zeroes its alpha so it adds light, and as it cools toward 0 it starts
 * occluding — fire turns into smoke without changing draw calls.
 */
export function createParticleMaterial({ atlas, lighting, sharedLighting = false, conditionalNoise = false }) {
  const a = attribute('vfxA', 'vec4');
  const b = attribute('vfxB', 'vec4');
  const c = attribute('vfxC', 'vec4');
  const d = attribute('vfxD', 'vec4');
  const e = attribute('vfxE', 'vec4');

  const center = a.xyz;
  const size = a.w;
  const rotation = b.x;
  const packed = e.x;
  const rampAndOrient = floor(packed);
  const orient = mod(rampAndOrient, 4);
  const rampIndex = floor(rampAndOrient.div(4));
  const seed = packed.sub(rampAndOrient).div(0.9);
  const corner = positionGeometry.xy;
  const cosR = cos(rotation);
  const sinR = sin(rotation);

  // Camera-facing, rotated.
  const camX = vec3(lighting.cameraRight).mul(cosR).add(vec3(lighting.cameraUp).mul(sinR));
  const camY = vec3(lighting.cameraUp).mul(cosR).sub(vec3(lighting.cameraRight).mul(sinR));
  // Axial: long side on the axis, broad side turned toward the camera.
  const axis = normalize(c.xyz);
  const toCamera = normalize(vec3(lighting.cameraPosition).sub(center));
  const axisSide = normalize(cross(axis, toCamera).add(vec3(lighting.cameraRight).mul(1e-4)));
  // Planar: lies in the plane whose normal is the axis (ground rings, decals in air).
  const reference = mix(vec3(0, 0, 1), vec3(1, 0, 0), step(0.99, abs(axis.z)));
  const planeT = normalize(cross(reference, axis));
  const planeB = cross(axis, planeT);
  const planeX = planeT.mul(cosR).add(planeB.mul(sinR));
  const planeY = planeB.mul(cosR).sub(planeT.mul(sinR));

  const wCamera = float(1).sub(step(0.5, orient));
  const wAxis = step(0.5, orient).sub(step(1.5, orient));
  const wPlane = step(1.5, orient);
  const basisX = camX.mul(wCamera).add(axisSide.mul(wAxis)).add(planeX.mul(wPlane));
  const basisY = camY.mul(wCamera).add(axis.mul(wAxis)).add(planeY.mul(wPlane));
  const extentY = mix(size, c.w, wAxis);

  const worldPosition = center
    .add(basisX.mul(corner.x.mul(size)))
    .add(basisY.mul(corner.y.mul(extentY)));

  // Varyings, packed four to a slot: WebGPU allows 16 vertex outputs and
  // every scalar varying would take a whole one.
  const tile = b.y;
  const tileA = floor(tile.add(1e-3));
  const vBasisX = varying(basisX);
  const vBasisY = varying(basisY);
  const vSprite = varying(vec4(uv(), tileA, tile.sub(tileA)));
  const vLook = varying(vec4(b.z, b.w, d.w, rampIndex));
  const vColour = varying(vec4(d.xyz, e.z));
  const vMotion = varying(vec4(mod(e.y, 2), step(1.5, e.y), e.w, seed));
  const vLocalUv = vSprite.xy;
  const vTileA = vSprite.z;
  const vFrac = vSprite.w;
  const vHeat = vLook.x;
  const vAlpha = vLook.y;
  const vEmissive = vLook.z;
  const vRamp = vLook.w;
  const vTint = vColour.xyz;
  const vAdditive = vColour.w;
  const vLit = vMotion.x;
  const vBillow = vMotion.y;
  const vLife = vMotion.z;
  const vSeed = vMotion.w;
  // The sprite's facing, turned toward the camera, rebuilt per fragment.
  const basisZRaw = normalize(cross(vBasisX, vBasisY));
  const vBasisZ = basisZRaw.mul(sign(dot(basisZRaw, vec3(lighting.cameraPosition).sub(positionWorld)).add(1e-5)));

  // Boiling: puffs warp their own texture with slowly evolving noise, more as
  // they age, so the silhouette curls and changes instead of only scaling.
  // Hot blackbody flames advect briskly upward, carving flickering tongues and
  // incandescent combustion veins from the same two shared world-noise fetches.
  const noise = acquireWorldNoise().texture;
  const patch = vec2(vSeed.mul(7.3), vSeed.mul(3.1));
  const isFireRamp = float(1).sub(step(float(0.5), vRamp));
  const fireActivity = vBillow.mul(isFireRamp).mul(smoothstep(float(0.22), float(0.68), vHeat));
  const scrollY = mix(float(-0.12), float(-0.56), fireActivity);
  const warpScale = mix(float(0.55), float(0.78), fireActivity);
  const warpUv = vLocalUv.mul(warpScale).add(patch).add(vec2(lighting.time.mul(0.03), lighting.time.mul(scrollY)));
  const warp = sampleParticleNoise(noise, warpUv, WORLD_NOISE_LAYERS.macro, vBillow, conditionalNoise)
    .rg.sub(0.5).mul(2.4);
  const heightGain = mix(float(1), vLocalUv.y.mul(0.95).add(0.22), fireActivity);
  const warpAmount = vBillow.mul(vLife.mul(0.12).add(0.05).add(fireActivity.mul(0.055))).mul(heightGain);
  const boiled = vLocalUv.add(warp.mul(warpAmount));
  // Keep the warp inside the tile so it never samples a neighbour.
  const localUv = clamp(boiled, 0.02, 0.98);
  const texel = mix(
    texture(atlas, atlasTileUv(vTileA, localUv)),
    texture(atlas, atlasTileUv(min(vTileA.add(1), float(63)), localUv)),
    vFrac,
  );
  // Erosion & fire filaments: one sky-layer tap yields Voronoi cells (R), wisps
  // (G) and turbulent erosion (B). Smoke tears late in life; hot fire licks up
  // through its body and carves incandescent veins into the blackbody heat.
  const skyScroll = vec2(lighting.time.mul(0.05), lighting.time.mul(fireActivity.mul(-0.78)));
  const skyUv = vLocalUv.mul(mix(float(0.9), float(1.32), fireActivity)).sub(patch).add(skyScroll);
  const skySample = sampleParticleNoise(noise, skyUv, WORLD_NOISE_LAYERS.sky, vBillow, conditionalNoise);
  const tear = skySample.b;
  const flameLick = mix(skySample.g, skySample.b, 0.55);
  const erode = vBillow.mul(smoothstep(0.35, 1, vLife).mul(0.7).add(fireActivity.mul(vLocalUv.y).mul(0.32)));
  // Only ever removes coverage: boosting soft edges back up outlines every puff.
  const tearField = mix(tear, flameLick, fireActivity);
  const coverage = texel.a.mul(float(1).sub(clamp(erode, 0, 0.92).mul(smoothstep(0.24, 0.76, float(1).sub(tearField)))));
  const detail = texel.b;
  const nxy = texel.rg.mul(2).sub(1);
  const nz = sqrt(max(float(0), float(1).sub(dot(nxy, nxy))));
  // Puffs keep a gentler relief; their volume comes from the density cues below.
  const relief = mix(1, 0.7, vBillow);
  const bumped = vBasisX.mul(nxy.x.mul(relief)).add(vBasisY.mul(nxy.y.mul(relief))).add(vBasisZ.mul(nz));
  // Solid sprites flatten toward the camera at their thin fringe. Puffs keep one
  // blend everywhere: a fringe that turns back to the camera catches the sun
  // differently from the body just inside it, and draws a ring round every puff.
  const facing = mix(smoothstep(0.35, 0.9, texel.a), 0.6, vBillow);
  const normal = normalize(mix(vBasisZ, bumped, facing));

  // Per-texel heat: hot cores, cooler fringes, plus live turbulent combustion
  // filaments and gentle organic flicker on active fire particles.
  const fireVeins = mix(skySample.r, skySample.b, 0.45).sub(0.5).mul(0.46).mul(fireActivity);
  const fireFlicker = sin(lighting.time.mul(17.3).add(vSeed.mul(43.7))).mul(0.055).mul(fireActivity).add(1);
  const heat = clamp(vHeat.mul(detail.mul(0.82).add(0.28).add(fireVeins)).mul(fireFlicker), 0, 1);
  const ramp = sampleRamp(atlas, vRamp, heat);
  const emission = ramp.rgb.mul(ramp.a).mul(vEmissive).mul(lighting.emissionScale).mul(mix(vTint, vec3(1), vLit));
  // Density: thick cores self-shadow and occlude their crevices, thin fringes
  // let light through. Each puff also shifts a little warm or cool.
  const density = smoothstep(0.15, 0.95, texel.a).mul(detail.mul(0.35).add(0.65));
  const hue = vSeed.sub(0.5).mul(0.16).mul(vBillow);
  const varied = vTint.mul(vec3(float(1).add(hue), 1, float(1).sub(hue)));
  const crevices = mix(float(1), detail.mul(0.3).add(0.7), density.mul(vBillow));
  const albedo = varied.mul(crevices);
  const lit = sharedLighting
    ? shadeParticleBlend(lighting, positionWorld, normal, density, vBillow)
    : mix(
      shadeVfx(lighting, positionWorld, normal, 0.62),
      shadeVolume(lighting, positionWorld, normal, density),
      vBillow,
    );
  const reflected = albedo.mul(lit).mul(vLit).mul(float(1).sub(clamp(heat.mul(1.3), 0, 1)));
  const alpha = clamp(coverage.mul(vAlpha), 0, 1);

  const material = new MeshBasicNodeMaterial();
  material.name = 'vfx-particles';
  material.positionNode = worldPosition;
  material.colorNode = reflected.add(emission).mul(alpha);
  material.opacityNode = alpha.mul(float(1).sub(vAdditive));
  material.transparent = true;
  material.depthWrite = false;
  material.depthTest = true;
  material.side = THREE.DoubleSide;
  material.fog = false;
  material.toneMapped = false;
  material.blending = THREE.CustomBlending;
  material.blendEquation = THREE.AddEquation;
  material.blendSrc = THREE.OneFactor;
  material.blendDst = THREE.OneMinusSrcAlphaFactor;
  material.blendEquationAlpha = THREE.AddEquation;
  material.blendSrcAlpha = THREE.OneFactor;
  material.blendDstAlpha = THREE.OneMinusSrcAlphaFactor;
  return material;
}
