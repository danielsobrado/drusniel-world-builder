import { clamp, cross, dFdx, dFdy, dot, float, max, normalLocal, positionWorld, sqrt, uv, mix, vec3 } from 'three/tsl';

// Room batches translate with the floating origin. Their axes already match world space.
export function mappedNormal(n, map, strength, dx, dy, du, dv) {
  const x = cross(dy, n), y = cross(n, dx);
  const tangent = x.mul(du.x).add(y.mul(dv.x));
  const bitangent = x.mul(du.y).add(y.mul(dv.y));
  const scale = sqrt(max(max(dot(tangent, tangent), dot(bitangent, bitangent)), 1e-20));
  const offset = tangent.mul(map.x).add(bitangent.mul(map.y)).mul(strength).div(scale);
  return n.mul(max(map.z, 1e-4)).add(offset).normalize();
}

export function filteredRoughness(roughness, map, strength) {
  const variance = clamp(dot(map, map).oneMinus(), 0, 1).mul(strength * strength);
  return sqrt(clamp(roughness.mul(roughness).add(variance), 0, 1));
}

export function roomSurface(spec, arm, map) {
  const roughness = arm ? arm.g : float(spec.roughness);
  const strength = spec.normalStrength;
  if (!strength || !map) return { gain: spec.gain, roughness };
  return {
    gain: arm ? arm.r.mul(spec.gain) : spec.gain,
    normal: mappedNormal(normalLocal.normalize(), map, strength, dFdx(positionWorld), dFdy(positionWorld), dFdx(uv()), dFdy(uv())),
    roughness: filteredRoughness(roughness, map, strength),
  };
}

/** Zero roughness marks uncoated plain geometry without a finish override. */
export function plainFinish(surface, pair, tint) {
  const metal = pair.y;
  return {
    roughness: pair.x.greaterThan(0).select(pair.x, surface.roughness),
    gain: mix(surface.gain, 1, metal),
    f0: mix(vec3(0.04), tint, metal),
    metal,
  };
}
