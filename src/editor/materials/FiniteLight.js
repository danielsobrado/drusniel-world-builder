import { dot, mix } from 'three/tsl';

// GGX with Schlick masking. Callers supply the Fresnel term and cosine separately.
export function finiteLobe(light, view, normal, roughness, angularRadius) {
  const sum = view.add(light);
  const half = sum.div(sum.length().max(0.0001));
  const nh = dot(normal, half).clamp(0, 1);
  const nv = dot(normal, view).clamp(0.001, 1);
  const nl = dot(normal, light).clamp(0, 1);
  const alpha = roughness.mul(roughness).add(angularRadius).clamp(0.09, 1);
  const a2 = alpha.mul(alpha);
  const denom = nh.mul(nh).mul(a2.sub(1)).add(1);
  const distribution = a2.div(denom.mul(denom));
  const k = alpha.mul(0.5);
  const mask = cosine => mix(cosine, 1, k);
  return { half, gain: distribution.div(mask(nv).mul(mask(nl)).mul(4)).min(8) };
}
