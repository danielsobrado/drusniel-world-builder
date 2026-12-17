import { windowDust } from './WindowDust.js';
import { Fn, If, abs, cameraPosition, dot, float, length, max, min, positionWorld, smoothstep, vec2, vec3 } from 'three/tsl';
import { SIDE_PANE } from './WindowFrame.js';

/** Length fraction of the eye-to-surface segment within a finite sun beam. */
export function beamFraction(start, delta, halfSize, bar = 0) {
  const safeAxis = d => abs(d).greaterThan(0.00001).select(d, float(0.00001));
  const safe = vec3(safeAxis(delta.x), safeAxis(delta.y), safeAxis(delta.z));
  const a = halfSize.negate().sub(start).div(safe);
  const b = halfSize.sub(start).div(safe);
  const lo = min(a, b), hi = max(a, b);
  const enter = max(0, max(lo.x, max(lo.y, lo.z)));
  const leave = min(1, min(hi.x, min(hi.y, hi.z)));
  const length = max(0, leave.sub(enter));
  if (!bar) return length;
  // Remove the two glazing bars, counting their intersection once.
  const aBar = float(-bar).sub(start.xy).div(safe.xy);
  const bBar = float(bar).sub(start.xy).div(safe.xy);
  const u = max(enter, min(aBar, bBar)), v = min(leave, max(aBar, bBar));
  const blocked = max(vec2(0), v.sub(u));
  return max(0, length.sub(blocked.x).sub(blocked.y).add(max(0, min(v.x, v.y).sub(max(u.x, u.y)))));
}

/** Shear into the illuminated pane's frame, where the shaft is an axis-aligned box. */
export function windowShaft({ density, reach, dust }, local, frame, sun, active) {
  const right = frame.xy, front = vec2(right.y, right.x.negate());
  const side = dot(right, sun.xz);
  const positive = side.greaterThan(0);
  const across = positive.select(local.y, local.x);
  const visible = positive.select(frame.w, frame.z);
  const slope = vec2(dot(front, sun.xz), sun.y).div(max(abs(side), 0.02));
  const half = float(reach / 2);
  const start = vec3(local.zw.add(slope.mul(across)), across.sub(half));
  const eye = cameraPosition.sub(positionWorld);
  const dx = dot(right, eye.xz).mul(positive.select(float(-1), float(1)));
  const delta = vec3(vec2(dot(front, eye.xz), eye.y).add(slope.mul(dx)), dx);
  const size = vec3(SIDE_PANE.halfWidth, SIDE_PANE.height / 2, half);
  const gate = visible.mul(smoothstep(0.06, 0.4, abs(side))).mul(smoothstep(0, 0.12, sun.y));
  return Fn(() => {
    const scatter = float(0).toVar();
    If(density.greaterThan(0).and(sun.y.greaterThan(0)).and(active.greaterThan(0)), () => {
      const path = beamFraction(start, delta, size, SIDE_PANE.bar).mul(length(eye));
      const beam = path.mul(density).negate().exp().oneMinus();
      const lit = dust?.gain ? beam.add(windowDust(dust, start, delta, half, slope)) : beam;
      scatter.assign(lit.mul(gate));
    });
    return scatter;
  })();
}
