import { float, floor, int, mix, vec2 } from 'three/tsl';

/** Four hardware-linear taps equal the separable 16-tap positive cubic kernel. */
export function sampleOceanCubic(field, uv, size, layer) {
  const point = uv.mul(size).sub(0.5);
  const base = floor(point);
  const t = point.sub(base);
  const t2 = t.mul(t), t3 = t2.mul(t);
  const inv = vec2(1).sub(t);
  const w0 = inv.mul(inv).mul(inv).div(6);
  const w1 = t3.mul(3).sub(t2.mul(6)).add(4).div(6);
  const w2 = t3.mul(-3).add(t2.mul(3)).add(t.mul(3)).add(1).div(6);
  const w3 = t3.div(6);
  const g0 = w0.add(w1), g1 = w2.add(w3);
  const p0 = base.sub(0.5).add(w1.div(g0)).div(size);
  const p1 = base.add(1.5).add(w3.div(g1)).div(size);
  const tap = (x, y) => field.sample(vec2(x, y)).depth(int(layer)).level(float(0)).xy;
  return mix(mix(tap(p0.x, p0.y), tap(p1.x, p0.y), g1.x),
    mix(tap(p0.x, p1.y), tap(p1.x, p1.y), g1.x), g1.y);
}
