import { abs, cameraPosition, clamp, dot, float, max, mix, normalLocal, positionWorld, smoothstep, varying, vec2 } from 'three/tsl';
import { SIDE_PANE } from './WindowFrame.js';

export function validateResponse({ fireThreshold, materials }) {
  const valid = n => Number.isFinite(n) && n >= 0 && n <= 1;
  if (!Number.isFinite(fireThreshold) || fireThreshold <= 0 || !materials ||
    Object.values(materials).some(m => !valid(m?.gain) || !valid(m?.roughness))) throw new Error('Invalid room surface response');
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

/** Reuse the projection frame and its visibility bits. Decode yaw and masks before interpolation. */
export function roomReflection(surface, local, right, front, mask, facing, fill, key) {
  const view = cameraPosition.sub(positionWorld).normalize();
  const normal = normalLocal.normalize();
  const cosine = clamp(dot(normal, view), 0, 1);
  const ray = normal.mul(cosine.mul(2)).sub(view);
  const along = vec2(dot(ray.xz, varying(right)), dot(ray.xz, varying(front)));
  const positive = along.x.greaterThan(0);
  const across = positive.select(local.y, local.x);
  const visible = positive.select(varying(mask.mul(0.5).floor()), varying(mask.mod(2)));
  const sun = positive.select(varying(facing.z), varying(facing.y));
  const coverage = paneCoverage(across, along, ray.y, local.zw, surface.roughness);
  const fresnel = mix(0.04, 1, cosine.oneMinus().pow(5));
  return fill.add(key.mul(sun)).mul(coverage).mul(visible).mul(fresnel).mul(surface.gain);
}
