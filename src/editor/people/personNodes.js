import { attribute, clamp, cos, dot, float, floor, fract, mix, normalize, positionGeometry, sin, step, varying, vec3 } from 'three/tsl';
import { ROLE } from './PeopleParts.js';

/** The turn of a limb about an axis across the body, at a height and as far forward, for a point or a direction. */
function turned(vector, angle, high, forward) {
  const y = vector.y.sub(high), z = vector.z.sub(forward), c = cos(angle), s = sin(angle);
  return vec3(vector.x, y.mul(c).sub(z.mul(s)).add(high), y.mul(s).add(z.mul(c)).add(forward));
}

/** 1 where a speck of somebody is still to be seen while they come or go, `share` of them being there. */
export function speckled(share) {
  const speck = floor(varying(positionGeometry).mul(90));
  return step(fract(sin(dot(speck, vec3(12.99, 78.23, 37.72))).mul(43758.55)), share.sub(0.001));
}

/**
 * What every material of a person or an animal shares: where a vertex is, which way it faces, its colour, and whether a speck of
 * somebody who is going in at a door is still to be seen. Read from the buffers of `Crowd`.
 * @param {{ topples?: boolean }} [options] `topples`: the spare number of `trim` is how far over they have gone, in radians
 */
export function personNodes({ topples = false } = {}) {
  const place = attribute('place', 'vec4'), pose = attribute('pose', 'vec4'), cloth = attribute('cloth', 'vec4'), limb = attribute('limb', 'vec4'), tint = attribute('tint', 'vec4');
  // Positive angles bring a limb forward.
  const angle = limb.x.mul(pose.x).add(limb.y.mul(pose.y)).add(limb.z.mul(pose.z)).negate();
  const facing = (v) => vec3(v.x.mul(cos(place.w)).add(v.z.mul(sin(place.w))), v.y, v.z.mul(cos(place.w)).sub(v.x.mul(sin(place.w))));
  const roll = topples ? attribute('trim', 'vec4').w : null;
  const over = (v) => (roll ? vec3(v.x.mul(cos(roll)).sub(v.y.mul(sin(roll))), v.x.mul(sin(roll)).add(v.y.mul(cos(roll))), v.z) : v);
  // Whose dye a vertex takes, one weight to each.
  const takes = (role) => clamp(tint.w.sub(role).abs().oneMinus(), 0, 1);
  const dye = vec3(takes(ROLE.own)).add(cloth.rgb.mul(takes(ROLE.cloth))).add(attribute('trim', 'vec4').rgb.mul(takes(ROLE.trim)))
    .add(attribute('hair', 'vec4').rgb.mul(takes(ROLE.hair))).add(attribute('skin', 'vec4').rgb.mul(takes(ROLE.skin)));
  return {
    position: facing(over(turned(positionGeometry, angle, limb.w, attribute('hinge', 'float')))).mul(cloth.w).add(place.xyz),
    normal: normalize(varying(facing(over(turned(attribute('normal', 'vec3'), angle, float(0), float(0)))))),
    albedo: varying(tint.rgb.mul(dye)),
    shown: speckled(varying(pose.w)),
    /** Folds and the space between the legs are dark. */
    hollow: mix(0.7, 1, clamp(varying(positionGeometry.y).mul(1.4), 0, 1)),
  };
}
