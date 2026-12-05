import { clamp, exp, float, fract, max, min, mix, oneMinus, pow, sin, smoothstep, vec2 } from 'three/tsl';
import { directionalCarriers, SURF_FOAM_BREAKUP, WHITECAP_BREAKUP } from '../water/SeaSurfMath.js';
import { SEA_SWELL_COMPONENTS } from '../water/SeaSwell.js';
import { periodicFbm2 } from './PeriodicNoiseNodes.js';
import { createSeaRefractionPhaseNode } from './SeaRefractionNodes.js';
import { createSeaDiffractionPhaseNode } from './SeaDiffractionNodes.js';
import { erodeFoamLace, sampleCoastalFoamPattern } from './CoastalFoamPatterns.js';

/** Depth-following surf on an arbitrary coast; all pattern origins are bounded. */
/**
 * Whitecap breakup, lace and storm streaks. The drift stays slow, but the shapes evolve:
 * the warp cycles in about a minute, and the fine octave drifts against the coarse one,
 * so a foam patch reshapes within seconds instead of sliding by unchanged for minutes.
 */
const FOAM_WARP_RATE = [0.093, 0.069];
const FOAM_FINE_DRIFT = [-0.06, 0.045];
/** Lattice cells per medium foam-lace tile (`surfLace` scale 0.19 => ~5.26 m medium, ~2.63 m fine). */
const SURF_FOAM_LACE_CELLS = 1;
/** Lattice cells per foam clump tile (~42 m); divides the 512-cell wrap, so it stays seamless. */
const SURF_FOAM_CLUMP_CELLS = 8;
const SURF_FOAM_CLUMP_DRIFT = [0.0021, -0.0013];

/** TSL twin of `surfFoamEnvelope`: bands near shore, clumps farther out, gone with depth. */
export function surfFoamEnvelopeNode({ patterns, localXZ, time, shoreDistance, waterDepth, waterNoise, breakup = SURF_FOAM_BREAKUP }) {
  const b = breakup;
  const depthFade = oneMinus(smoothstep(b.depthFadeStartMeters, b.depthFadeEndMeters, waterDepth));
  if (!waterNoise) return depthFade;
  const drift = vec2(time.mul(SURF_FOAM_CLUMP_DRIFT[0]).mod(64), time.mul(SURF_FOAM_CLUMP_DRIFT[1]).mod(64));
  // The CC0 library's perlin channel (water noise B), one tap at a coarse scale.
  const clump = waterNoise(patterns.latticePoint('surfLace', localXZ).div(SURF_FOAM_CLUMP_CELLS).add(drift)).b;
  const threshold = mix(float(b.nearThreshold), float(b.farThreshold), clamp(shoreDistance.div(b.reachMeters), 0, 1));
  return smoothstep(threshold.sub(b.softness), threshold.add(b.softness), clump).mul(depthFade);
}

/** TSL twin of `whitecapGate`; the scatter tap is the CC0 perlin (water noise B), or 1 without it. */
export function whitecapGateNode({ patterns, localXZ, time, dominantPhase, waterNoise, breakup = WHITECAP_BREAKUP }) {
  const b = breakup;
  const crest = smoothstep(b.crestStart, b.crestEnd, sin(dominantPhase));
  if (!waterNoise || !patterns) return crest;
  const drift = vec2(time.mul(SURF_FOAM_CLUMP_DRIFT[1]).mod(64), time.mul(SURF_FOAM_CLUMP_DRIFT[0]).mod(64));
  const scatter = waterNoise(patterns.latticePoint('surfLace', localXZ).div(b.scatterCells).add(drift)).b;
  return crest.mul(smoothstep(b.scatterStart, b.scatterEnd, scatter));
}

export function createSeaFoamPattern(patterns, localXZ, time, waterNoise = null) {
  return sampleCoastalFoamPattern({
    waterNoise,
    point: patterns.latticePoint('surfLace', localXZ),
    clock: time,
    cells: SURF_FOAM_LACE_CELLS,
  });
}

export function createSeaFoamNoise(patterns, localXZ, time, waterNoise = null) {
  if (waterNoise) return createSeaFoamPattern(patterns, localXZ, time, waterNoise).laceHeight;
  const point=patterns.latticePoint('surfLace',localXZ)
    .add(vec2(time.mul(0.021).mod(512),time.mul(-0.013).mod(512)));
  // Independent, bounded phases warp the lattice without creating chunk seams.
  // The old sea-normal height channel repeated the same crest stamp every 5 m.
  const warp=vec2(
    sin(patterns.wavePhase('surfLaceWarpX',localXZ).add(time.mul(FOAM_WARP_RATE[0]).mod(Math.PI*2))),
    sin(patterns.wavePhase('surfLaceWarpZ',localXZ).sub(time.mul(FOAM_WARP_RATE[1]).mod(Math.PI*2))),
  ).mul(0.85);
  const warped = point.add(warp);
  // Wrapped by the noise's 512-cell period, so the fine octave stays seamless across chunks.
  const fineDrift = vec2(time.mul(FOAM_FINE_DRIFT[0]).mod(512), time.mul(FOAM_FINE_DRIFT[1]).mod(512));
  return periodicFbm2(warped).mul(.7)
    .add(periodicFbm2(warped.mul(4).add(vec2(19.3, 7.1)).add(fineDrift)).mul(.3)).toVar('seaFoamField');
}

export function createSeaSurfNodes({
  swell, waterDepth, shoreDistance, localXZ, patterns, time, settings,
  offshoreAmplitude, legacyAmplitude, exposure, seaMask, waterCoverage,
  waterNoise = null,
}) {
  if (settings.enabled && settings.model === 'directionalBreakers' && patterns) {
    return createDirectionalSurfNodes({
      swell, waterDepth, shoreDistance, localXZ, patterns, time, settings,
      offshoreAmplitude, legacyAmplitude, exposure, seaMask, waterCoverage,
      waterNoise,
    });
  }
  if (!settings.enabled || !patterns) return null;
  const wave = SEA_SWELL_COMPONENTS[0];
  const along = patterns.wavePhase('surfAlong', localXZ);
  const group = patterns.wavePhase('surfGroup', localXZ)
    .add(time.mul(wave.angularSpeed * settings.setGroup).mod(Math.PI * 2));
  const set = oneMinus(sin(group.add(sin(along).mul(1.6))).mul(0.5).add(0.5).mul(settings.setDepth));
  // Increasing depth advances phase; positive time sends each crest ashore.
  const phase = float(wave.phase).add(time.mul(wave.angularSpeed).mod(Math.PI * 2))
    .add(sin(along).mul(settings.phaseWarp)).add(waterDepth.mul(settings.depthPhaseScale));
  const s = sin(phase);
  const near = s.add(s.mul(s).sub(0.5).mul(0.45)).div(1.225).mul(set);
  const offshore = smoothstep(settings.fadeStart, settings.fadeEnd, waterDepth);
  const foamPattern = createSeaFoamPattern(patterns, localXZ, time, waterNoise);
  const age = fract(phase.sub(Math.PI / 2).div(Math.PI * 2));
  const zone = smoothstep(settings.breakDepthStart, settings.breakDepthFull, waterDepth)
    .mul(oneMinus(smoothstep(settings.breakDepthFade, settings.breakDepthEnd, waterDepth)))
    .mul(smoothstep(1 - settings.setDepth * 0.6 - 0.001, 1 - settings.setDepth * 0.1, set))
    .mul(oneMinus(offshore));
  const roll = smoothstep(0.90, 0.985, age);
  const trail = exp(age.mul(-settings.trail));
  const eroded = erodeFoamLace({
    density: max(roll, trail.mul(0.82)).mul(zone).mul(float(settings.strength)),
    laceHeight: foamPattern.laceHeight,
    frothDetail: foamPattern.frothDetail,
    uvFootprint: foamPattern.uvFootprint,
  });
  // Over a gently shelving bed the depth term crowds crests closer than a
  // pixel; drawn there they aliased into white fingerprint whorls.
  const resolved = oneMinus(smoothstep(0.35, 1.1, phase.fwidth()));
  return {
    foamNoise: foamPattern.laceHeight,
    foamPattern,
    height: mix(near, swell.height, offshore),
    offshore,
    foam: mix(eroded.coverage, eroded.thickness, 0.5).mul(resolved),
    foamThickness: eroded.thickness.mul(resolved),
    subsurfaceFoam: max(roll, trail).mul(zone).mul(resolved).mul(0.42),
  };
}

/** Shoreline distance provides a coherent scalar phase over flat shelves and curved coasts. */
function createDirectionalSurfNodes({
  swell, waterDepth, shoreDistance, localXZ, patterns, time, settings,
  offshoreAmplitude, legacyAmplitude, exposure, seaMask, waterCoverage,
  waterNoise = null,
}) {
  const { directional, breaking } = settings;
  const phases = [];
  const packets = [];
  let packetEnergy = float(0);

  directionalCarriers.forEach((wave, index) => {
    const carrierPhase = float(wave.phase).add(time.mul(wave.angularSpeed).mod(Math.PI * 2))
      .add(shoreDistance.mul(directional.waveNumbers[index]))
      .add(patterns.wavePhase(`surfOblique${index}`, localXZ));
    const refractedPhase = settings.refraction.enabled
      ? carrierPhase.add(createSeaRefractionPhaseNode({
        waterDepth, shoreDistance, wave, referenceWaveNumber: directional.waveNumbers[index],
        directional, settings: settings.refraction,
      }))
      : carrierPhase;
    const phase = settings.diffraction.enabled
      ? refractedPhase.add(createSeaDiffractionPhaseNode({
        exposure, shoreDistance, wave, settings: settings.diffraction,
      })).toVarying(`seaCoastalSurfPhase${index}`)
      : settings.refraction.enabled ? refractedPhase.toVarying(`seaRefractedSurfPhase${index}`)
        : refractedPhase;
    const packetA = patterns.wavePhase(`surfPacketA${index}`, localXZ)
      .add(time.mul(wave.angularSpeed * 0.08).mod(Math.PI * 2));
    const packetB = patterns.wavePhase(`surfPacketB${index}`, localXZ)
      .sub(time.mul(wave.angularSpeed * 0.05).mod(Math.PI * 2));
    const packet = clamp(float(0.78).add(sin(packetA).mul(0.14)
      .add(sin(packetB).mul(0.08)).mul(directional.packetModulation)),
    directional.packetMinimum, directional.packetMaximum);
    phases.push(phase);
    packets.push(packet);
    packetEnergy = packetEnergy.add(packet.mul(directional.carrierWeights[index]));
  });

  const blend = smoothstep(settings.fadeStart, settings.fadeEnd, waterDepth);
  const gain = clamp(pow(
    float(breaking.shoalingReferenceDepthMeters).div(
      max(waterDepth, float(breaking.minimumCalculationDepthMeters))), 0.25),
  1, breaking.maximumShoalingGain);
  const incident = offshoreAmplitude.mul(exposure).mul(gain);
  const ratio = incident.mul(packetEnergy).mul(2).div(
    max(waterDepth, float(1e-6)).mul(breaking.gamma));
  const breakingIntensity = smoothstep(breaking.onsetRatio, breaking.fullRatio, ratio)
    .mul(smoothstep(breaking.shallowFadeStartMeters, breaking.shallowFadeEndMeters, waterDepth))
    .mul(oneMinus(blend))
    .toVar('seaBreakerIntensity');
  const skew = float(breaking.minimumCrestSkew)
    .add(breakingIntensity.mul(breaking.maximumCrestSkew - breaking.minimumCrestSkew));
  const norm = float(1).add(skew.mul(0.28));

  let nearHeight = float(0);
  let foamCrests = float(0);
  phases.forEach((phase, index) => {
    const s = sin(phase);
    const shapedPhase = phase.add(skew.mul(s));
    const shape = sin(shapedPhase)
      .add(s.mul(s).sub(0.5).mul(skew).mul(0.28)).div(norm);
    const weight = packets[index].mul(directional.carrierWeights[index]);
    nearHeight = nearHeight.add(shape.mul(weight));
    const age = fract(phase.sub(Math.PI / 2).div(Math.PI * 2));
    const crest = smoothstep(0.65, 0.95, sin(shapedPhase))
      .mul(breaking.rollerStrength);
    const trail = smoothstep(0, 0.045, age)
      .mul(exp(age.mul(-breaking.trailDecay)))
      .mul(oneMinus(smoothstep(0.85, 1, age)));
    foamCrests = max(foamCrests, max(crest, trail).mul(weight));
  });
  nearHeight = clamp(nearHeight.div(max(packetEnergy, float(1e-6))), -1, 1);
  const depthCap = waterDepth.mul(0.5 * breaking.gamma);
  const visibleAmplitude = min(incident.mul(packetEnergy), depthCap)
    .mul(oneMinus(breakingIntensity.mul(breaking.dissipationStrength)))
    .mul(smoothstep(breaking.shallowFadeStartMeters, breaking.shallowFadeEndMeters, waterDepth))
    .mul(seaMask).mul(waterCoverage);
  const amplitude = mix(visibleAmplitude, legacyAmplitude, blend)
    .toVarying('seaDirectionalAmplitude');
  const height = mix(nearHeight, swell.height, blend);
  const displacement = mix(nearHeight.mul(visibleAmplitude),
    swell.height.mul(legacyAmplitude), blend);
  const foamPattern = createSeaFoamPattern(patterns, localXZ, time, waterNoise);
  const resolved = oneMinus(smoothstep(0.35, 1.1, phases[0].fwidth()));
  // Slight organic breakup on breaking roller density creates natural ragged
  // whitewater fronts that erode into stretching bubble-lace trails behind.
  const rollerOrganic = foamPattern.organicWarp.mul(0.16).add(0.92).clamp(0.72, 1.12);
  const envelope = surfFoamEnvelopeNode({ patterns, localXZ, time, shoreDistance, waterDepth, waterNoise });
  const surfDensity = foamCrests.mul(breakingIntensity).mul(rollerOrganic).mul(envelope)
    .mul(settings.strength).mul(oneMinus(blend)).mul(seaMask).mul(waterCoverage).clamp(0, 0.84);
  const eroded = erodeFoamLace({
    density: surfDensity,
    laceHeight: foamPattern.laceHeight,
    frothDetail: foamPattern.frothDetail,
    uvFootprint: foamPattern.uvFootprint,
    edgeMin: 0.12,
    edgeMax: 0.29,
    bodyFloor: 0.58,
    bodyStrength: 0.24,
    // Thin trails vanish instead of netting the shelf with isolated white threads.
    presenceStart: 0.16,
    presenceEnd: 0.38,
  });
  const foam = mix(eroded.coverage, eroded.thickness, 0.5).mul(resolved);
  const foamThickness = eroded.thickness.mul(resolved);
  // Soft suspended micro-bubble cloud beneath breaking rollers adds volumetric depth.
  const subsurfaceFoam = smoothstep(0.08, 0.72, surfDensity).mul(resolved).mul(0.42);
  return {
    height, displacement, amplitude, offshore: blend,
    foam, foamThickness, subsurfaceFoam,
    foamNoise: foamPattern.laceHeight, foamPattern,
    breaking: breakingIntensity,
  };
}
