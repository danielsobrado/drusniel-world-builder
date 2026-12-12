import { abs, cameraPosition, dot, float, length, max, mix, normalize, oneMinus,
  positionWorld, smoothstep, texture, vec2, vec3 } from 'three/tsl';
import { createSeaSwellNodes } from '../water/SeaSwell.js';
import { createOceanSwellNodes } from './OceanSwellNodes.js';
import { SEA_DETAIL_SLOPE_RANGE } from '../assets/godsEnd/seaDetail.js';

/** Two forward height probes approximate offshore swell occlusion, without another scene pass. */
export function createOceanStormNodes({ settings, localXZ, phaseOrigin, time, sharpness,
  amplitude, swell, sun, longSwell, oceanSwellOrigin, longWeight, offshoreWeight, storm, threshold }) {
  const horizontal = length(sun.xz);
  const direction = sun.xz.div(horizontal.max(0.001));
  const elevation = sun.y.max(0).div(horizontal.max(0.001));
  const stormWeight = smoothstep(0.2, 0.8, storm).mul(offshoreWeight);
  const currentHeight = swell.height.mul(amplitude).add(longSwell?.height ?? float(0));
  const heightAt = (point) => {
    const carrier = createSeaSwellNodes({ localXZ: point, phaseOrigin, time, sharpness }).height.mul(amplitude);
    return longSwell ? carrier.add(createOceanSwellNodes({ localXZ: point, origin: oceanSwellOrigin })
      .height.mul(longWeight)) : carrier;
  };
  let blocker = float(0);
  if (settings.shadowStrength > 0) {
    for (const distance of [settings.shadowNearMeters, settings.shadowFarMeters]) {
      const obstruction = heightAt(localXZ.add(direction.mul(distance)))
        .sub(currentHeight).sub(elevation.mul(distance));
      blocker = max(blocker, smoothstep(0, settings.shadowSoftnessMeters, obstruction));
    }
  }
  const daylight = smoothstep(0.005, 0.08, sun.y).mul(smoothstep(0.02, 0.12, horizontal));
  const visibility = oneMinus(blocker.mul(stormWeight).mul(daylight).mul(settings.shadowStrength))
    .toVarying('oceanStormVisibility');

  // Bounded analytic history, not a stored foam simulation. Absolute time makes seeks reproducible.
  let remnant = float(0);
  if (settings.foamHistoryStrength > 0) {
    for (const age of [settings.foamHistorySeconds * 0.5, settings.foamHistorySeconds]) {
      const prior = createSeaSwellNodes({ localXZ, phaseOrigin, time: time.sub(age).max(0), sharpness }).height;
      const birth = smoothstep(threshold, threshold.add(0.15), prior);
      remnant = max(remnant, birth.mul(Math.exp(-age / settings.foamDecaySeconds)));
    }
  }
  const foamHistory = remnant.mul(stormWeight).mul(settings.foamHistoryStrength)
    .toVarying('oceanStormFoamHistory');
  return { visibility, foamHistory };
}

/** Project the existing fine-wave map onto vertical faces near the viewer. */
export function oceanStormFaceSlope({ settings, map, patternXZ, height, slope, detailed, time, weight }) {
  if (!map || !patternXZ || settings.faceDetailStrength === 0) return detailed;
  const normal = normalize(vec3(slope.x.negate(), 1, slope.y.negate()));
  const view = normalize(cameraPosition.sub(positionWorld));
  const grazing = oneMinus(smoothstep(0.12, 0.55, abs(dot(normal, view))));
  const steep = smoothstep(0.22, 0.9, length(slope));
  const distance = cameraPosition.distance(positionWorld);
  const near = oneMinus(smoothstep(settings.faceDetailDistanceMeters * 0.5,
    settings.faceDetailDistanceMeters, distance));
  // patternXZ wraps at a multiple of the two-metre projected tile; no chunk-local seam.
  const vertical = height.mul(0.5).add(time.mul(0.08).mod(1));
  const alongX = texture(map, vec2(patternXZ.x.mul(0.5), vertical)).rg.mul(2).sub(1);
  const alongZ = texture(map, vec2(patternXZ.y.mul(0.5), vertical)).rg.mul(2).sub(1);
  const projected = vec2(alongX.x, alongZ.x).mul(SEA_DETAIL_SLOPE_RANGE * 0.12);
  return mix(detailed, slope.add(projected), grazing.mul(steep).mul(near).mul(weight)
    .mul(settings.faceDetailStrength));
}
