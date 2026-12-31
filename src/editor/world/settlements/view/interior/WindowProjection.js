import { abs, attribute, dot, floor, fwidth, max, min, mix, normalLocal, smoothstep, varying, vec2, vec4 } from 'three/tsl';
import { FRAME_SPAN, SIDE_PANE } from './WindowFrame.js';

const PENUMBRA = 0.012;
const CLEAR_HALF = SIDE_PANE.halfWidth - 0.01;
const HALF_HEIGHT = SIDE_PANE.height / 2;

/** The two side windows are parallel. Only the sun-facing one can project a patch. */
export function windowProjection(sun, side, front, mask, normal = null, shaft = null, active = null) {
  const local = attribute('windowFrame', 'vec4').sub(0.5).mul(FRAME_SPAN);
  const right = side.greaterThan(0);
  const visible = right.select(floor(mask.mul(0.5)), mask.mod(2));
  const across = right.select(local.y, local.x);
  const distance = max(across, 0).div(max(abs(side), 0.02));
  const hit = local.zw.add(vec2(front, sun.y).mul(distance));
  const facing = max(dot(normalLocal, sun), 0);
  const incidence = smoothstep(0.04, 0.28, abs(side)).mul(normal ? smoothstep(0, 0.04, facing) : facing);
  const reach = visible.mul(incidence).mul(smoothstep(0, 0.06, across));
  const ray = varying(vec4(hit, distance, reach));

  // Feather the opening and let the fine muntins merge at distance or subpixel coverage.
  const p = abs(ray.xy);
  const pixel = fwidth(ray.xy);
  const blur = max(pixel.x, pixel.y).mul(0.5).add(ray.z.mul(PENUMBRA)).add(0.006);
  const edge = min(p.x.negate().add(CLEAR_HALF), p.y.negate().add(HALF_HEIGHT));
  const opening = smoothstep(blur.negate(), blur, edge);
  const cross = min(p.x, p.y).sub(SIDE_PANE.bar);
  const diagonal = abs(p.y.sub(abs(p.x.sub(CLEAR_HALF / 2)).mul(0.76 / CLEAR_HALF))).sub(0.02);
  const bars = smoothstep(blur.negate(), blur, min(cross, diagonal));
  const glass = mix(bars, 0.8, smoothstep(0.02, 0.12, blur));
  const transmission = shaft?.pane
    ? mix(1, shaft.pane.transmission(ray.xy, ray.z.mul(abs(side)), shaft.density.mul(active)), shaft.fade) : 1;
  const projected = opening.mul(glass).mul(ray.w).mul(transmission);
  return normal ? projected.mul(max(dot(normal, sun), 0)) : projected;
}
