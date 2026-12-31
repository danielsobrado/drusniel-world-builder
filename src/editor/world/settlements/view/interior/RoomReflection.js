import { abs, cameraPosition, clamp, dFdx, dFdy, dot, float, max, mix, normalLocal, positionWorld, smoothstep, vec2 } from 'three/tsl';
import { SIDE_PANE } from './WindowFrame.js';

export function validateResponse({ fireThreshold, fireSpread = 0, emitters, materials }) {
  const valid = n => Number.isFinite(n) && n >= 0 && n <= 1;
  if (emitters && (!valid(emitters.amplitude) || ![emitters.hearth, emitters.candle, emitters.drift]
    .every(value => Number.isFinite(value) && value > 0))) throw new Error('Invalid room emitter clocks');
  if (!valid(fireSpread) || !Number.isFinite(fireThreshold) || fireThreshold <= 0 || !materials ||
    Object.values(materials).some(m => !valid(m?.gain) || !valid(m?.roughness) || !valid(m?.normalStrength ?? 0))) throw new Error('Invalid room surface response');
}

/** Integrate a blurred reflected ray over a rectangular emitter in room space. */
export function paneCoverage(across, along, height, point, roughness) {
  const distance = max(across, 0).div(max(abs(along.x), 0.001));
  const hit = point.add(vec2(along.y, height).mul(distance));
  const blur = roughness.mul(roughness).mul(distance).add(SIDE_PANE.bar);
  const axis = (coordinate, extent) => {
    const edge = abs(coordinate);
    return smoothstep(blur.negate(), blur, float(extent).sub(edge))
      .sub(smoothstep(blur.negate(), blur, edge.negate().sub(extent)));
  };
  return axis(hit.x, SIDE_PANE.halfWidth).mul(axis(hit.y, SIDE_PANE.height / 2))
    .mul(smoothstep(0, SIDE_PANE.inset, across)).mul(smoothstep(0, SIDE_PANE.bar, abs(along.x)));
}

/** A relief normal can turn the reflected ray into the wall. Fade at the geometric horizon. */
export function reflectionHorizon(ray, face, roughness) {
  return smoothstep(0, max(roughness.mul(roughness), 1e-4), dot(ray, face));
}

/** Reuse the projection frame and its visibility bits. Decode yaw and masks before interpolation. */
export function roomReflection(surface, local, frame, sunDirection, fill, key, diffuse, active) {
  const right = frame.xy, front = vec2(right.y, right.x.negate());
  const view = cameraPosition.sub(positionWorld).normalize();
  const face = normalLocal.normalize();
  const normal = surface.normal ?? face;
  const cosine = clamp(dot(normal, view), 0, 1);
  const ray = normal.mul(cosine.mul(2)).sub(view);
  const along = vec2(dot(ray.xz, right), dot(ray.xz, front));
  const positive = along.x.greaterThan(0);
  const across = positive.select(local.y, local.x);
  const visible = positive.select(frame.w, frame.z);
  const side = dot(right, sunDirection.xz);
  const sun = max(0, positive.select(side, side.negate()));
  const coverage = paneCoverage(across, along, ray.y, local.zw, surface.roughness);
  const fresnel = mix(surface.f0 ?? 0.04, 1, cosine.oneMinus().pow(5));
  const pane = coverage.mul(visible);
  let window = fill.add(key.mul(sun)).mul(pane);
  // A rough metal also reflects the broad room illumination outside the pane.
  if (surface.metal) {
    const indirect = surface.probe ? fill.mul(surface.probe) : 0;
    const broad = surface.local.add(diffuse).add(indirect).mul(surface.roughness).mul(surface.metal);
    window = window.add(broad.mul(pane.oneMinus()));
    if (surface.highlight) {
      const incoming = surface.highlight.xyz;
      // Opposing lights can cancel inside a triangle. Avoid normalizing that residual into a bright streak.
      const magnitude = incoming.length();
      const alignment = clamp(dot(ray, incoming).div(max(0.001, magnitude)), 0, 1);
      const alpha = max(0.08, surface.roughness.mul(surface.roughness));
      const dx = dFdx(ray), dy = dFdy(ray);
      const width = alpha.add(dot(dx, dx).add(dot(dy, dy)).mul(0.25)).min(1);
      const lobe = alpha.mul(width).div(width.add(alignment.oneMinus()).pow(2));
      const strength = lobe.mul(magnitude.min(surface.highlight.w)).mul(surface.metal).mul(surface.roughness.oneMinus());
      window = window.add(surface.radiance.mul(strength));
    }
  }
  const gain = surface.normal ? reflectionHorizon(ray, face, surface.roughness).mul(surface.gain) : surface.gain;
  const weight = fresnel.mul(gain);
  const env = surface.environment;
  if (!env) return window.mul(weight);
  const vertical = ray.y.greaterThan(0).select(env.ceiling, env.floor);
  const gloss = surface.roughness.oneMinus();
  const tint = mix(env.walls, vertical, abs(ray.y).mul(gloss));
  const reflected = tint.mul(surface.local.add(diffuse)).mul(env.weight).mul(active).mul(gloss).mul(pane.oneMinus());
  return window.add(reflected).mul(weight);
}
