import { dFdx, dFdy, fwidth, normalLocal, positionWorld, smoothstep, uv, vec2, vec3 } from 'three/tsl';
import { WORLD_NOISE_LAYERS, WORLD_NOISE_SIZE } from '../../../../stylized/worldNoiseLayout.js';
import { worldNoiseField } from '../../../../stylized/worldNoise.js';
import { mappedNormal } from './RoomSurface.js';

/** Use the existing grain-aligned UVs. Fade relief before its footprint becomes subpixel. */
export function materialDetail(surface, key, profile) {
  const coord = uv().mul(vec2(...profile.scale));
  const footprint = fwidth(coord).mul(WORLD_NOISE_SIZE);
  const resolved = smoothstep(1, 7, footprint.x.max(footprint.y)).oneMinus();
  const field = worldNoiseField(WORLD_NOISE_LAYERS.micro)(coord).sub(0.5).mul(2).mul(resolved);
  const wood = key === 'wood', stone = key === 'stone';
  const height = wood ? field.g : stone ? field.g.mul(0.7).add(field.b.mul(0.3)) : field.r;
  const pores = height.negate().max(0);
  const slope = wood ? vec2(field.r.mul(0.2), field.g) : vec2(field.r, field.g);
  const n = surface.normal ?? normalLocal.normalize();
  const normal = mappedNormal(n, vec3(slope, 1), profile.relief, dFdx(positionWorld), dFdy(positionWorld), dFdx(uv()), dFdy(uv()));
  const roughness = surface.roughness.add(height.mul(-profile.variation)).clamp(0.08, 1);
  const tint = height.sub(pores.mul(stone ? 0.5 : 0)).mul(profile.contrast).add(1);
  return { ...surface, normal, roughness, tint, reliefNoise: height };
}
