import { attribute, clamp, cos, dot, float, floor, fract, mix, normalize, positionGeometry, sin, step, varying, vec3 } from 'three/tsl';
import { ROLE } from './PeopleParts.js';

/** The turn of a limb about the x axis at its height, for a point or a direction. */
function turned(vector, angle, pivot) {
  const y = vector.y.sub(pivot), c = cos(angle), s = sin(angle);
  return vec3(vector.x, y.mul(c).sub(vector.z.mul(s)).add(pivot), y.mul(s).add(vector.z.mul(c)));
}

/**
 * What every material of a person shares: where a vertex is, which way it faces, its colour, and whether a speck of
 * somebody who is going in at a door is still to be seen. Read from the buffers of `Crowd`.
 */
export function personNodes() {
  const place = attribute('place', 'vec4'), pose = attribute('pose', 'vec4'), cloth = attribute('cloth', 'vec4'), limb = attribute('limb', 'vec4'), tint = attribute('tint', 'vec4');
  // Positive angles bring a limb forward.
  const angle = limb.x.mul(pose.x).add(limb.y.mul(pose.y)).add(limb.z.mul(pose.z)).negate();
  const facing = (v) => vec3(v.x.mul(cos(place.w)).add(v.z.mul(sin(place.w))), v.y, v.z.mul(cos(place.w)).sub(v.x.mul(sin(place.w))));
  // Whose dye a vertex takes, one weight to each.
  const takes = (role) => clamp(tint.w.sub(role).abs().oneMinus(), 0, 1);
  const dye = vec3(takes(ROLE.own)).add(cloth.rgb.mul(takes(ROLE.cloth))).add(attribute('trim', 'vec4').rgb.mul(takes(ROLE.trim)))
    .add(attribute('hair', 'vec4').rgb.mul(takes(ROLE.hair))).add(attribute('skin', 'vec4').rgb.mul(takes(ROLE.skin)));
  const speck = floor(varying(positionGeometry).mul(90));
  return {
    position: facing(turned(positionGeometry, angle, limb.w)).mul(cloth.w).add(place.xyz),
    normal: normalize(varying(facing(turned(attribute('normal', 'vec3'), angle, float(0))))),
    albedo: varying(tint.rgb.mul(dye)),
    shown: step(fract(sin(dot(speck, vec3(12.99, 78.23, 37.72))).mul(43758.55)), varying(pose.w).sub(0.001)),
    /** Folds and the space between the legs are dark. */
    hollow: mix(0.7, 1, clamp(varying(positionGeometry.y).mul(1.4), 0, 1)),
  };
}
