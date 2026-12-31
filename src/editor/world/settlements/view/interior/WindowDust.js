import { abs, dot, float, fract, length, max, min, sin, smoothstep, time, vec2 } from 'three/tsl';
import { SIDE_PANE } from './WindowFrame.js';

/** One drifting layer in room metres, clipped by the pane and the visible surface. */
export function windowDust(dust, start, delta, half, slope, pane = null, layer = 0) {
  const dz = abs(delta.z).greaterThan(0.0001).select(delta.z, float(0.0001));
  const t = float(dust.depth).sub(half).sub(start.z).div(dz);
  const hit = start.xy.add(delta.xy.mul(t));
  const p = abs(hit);
  const edge = min(float(SIDE_PANE.halfWidth).sub(p.x), float(SIDE_PANE.height / 2).sub(p.y));
  const open = smoothstep(0, SIDE_PANE.bar, min(edge, min(p.x, p.y).sub(SIDE_PANE.bar)));
  const uv = hit.sub(slope.mul(dust.depth)).add(vec2(0, time.mul(dust.fall))).div(dust.spacing);
  const cell = uv.floor().add(vec2(layer * 13, layer * 31));
  const hash = fract(sin(dot(cell, vec2(12.9898, 78.233))).mul(43758.5453));
  const drift = sin(time.add(hash.mul(6.283185))).mul(0.12);
  const center = vec2(hash.mul(0.6).add(0.2).add(drift), fract(hash.mul(17)).mul(0.6).add(0.2));
  const spot = smoothstep(0, dust.radius / dust.spacing, length(fract(uv).sub(center))).oneMinus();
  const fade = smoothstep(0, 0.1, min(t, t.oneMinus())).mul(smoothstep(0, dust.spacing, abs(delta.z)));
  const lit = pane ? smoothstep(dust.depth - dust.radius, dust.depth + dust.radius, pane.load(hit)) : 1;
  return spot.mul(open).mul(fade).mul(max(0, hash)).mul(dust.gain).mul(lit);
}
