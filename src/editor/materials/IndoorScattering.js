import { dot, float } from 'three/tsl';

// Integrate (1 - r²)² inside a finite light sphere, clipped to the eye-to-surface segment.
export function lampColumn(ray, lightFromEye, range) {
  const distance = dot(ray, ray).max(1e-8).sqrt();
  const radius = float(range).max(0.001);
  const centre = lightFromEye.div(radius);
  const along = dot(ray, centre).div(distance);
  const chord2 = along.mul(along).sub(dot(centre, centre)).add(1).clamp(0, 1);
  const limit = chord2.sqrt();
  const primitive = t => {
    const x = t.clamp(limit.negate(), limit);
    const x2 = x.mul(x);
    return x.mul(chord2.mul(chord2).sub(chord2.mul(x2).mul(2 / 3)).add(x2.mul(x2).mul(0.2)));
  };
  return primitive(distance.div(radius).sub(along)).sub(primitive(along.negate())).max(0);
}
