import { clamp, exp, float, mix, smoothstep, texture, vec2, vec3 } from 'three/tsl';
import { iceBend } from './IceRelief.js';

/** Metres under the face at which the ice is looked into, nearest first; each depth has cracks of its own. */
const DEPTHS = [0.03, 0.3, 0.95, 1.9];
/** Metres a tile of the structure map spans at the first depth, and how much more at each further one. */
const TILE = 4.3, TILE_GROWTH = 0.35;
/** Shortest a refracted ray may run into the ice per metre of depth, so that a glancing one does not run away. */
const LEAST_SINK = 0.4;
/** Per-metre loss of the view into clear and into milky ice. */
const VEIL_CLEAR = 0.25, VEIL_MILKY = 2.6;

/** The structure map on three sides, turned by `angle`. */
function structureAt(map, p, weights, angle) {
  const c = Math.cos(angle), s = Math.sin(angle);
  const turned = (uv) => texture(map, vec2(uv.x.mul(c).add(uv.y.mul(s)), uv.y.mul(c).sub(uv.x.mul(s))));
  return turned(p.zy).mul(weights.x).add(turned(p.xz).mul(weights.y)).add(turned(p.xy).mul(weights.z));
}

/**
 * What is frozen into the ice, seen through its face: threads, fracture sheets and bubbles that swim under the
 * cups as one walks past. The nearest cracks are white, for they turn back whatever light there is.
 *
 * @returns {{ light: Node, cloud: Node }} what the cracks scatter back (rgb), and the ice's own cloudiness (0..1)
 */
export function iceDepth({ structure, point, into, normal, weights, absorption, layers, crackGain, fracture, bubbles, scatter, near }) {
  const sink = into.dot(normal).negate().max(LEAST_SINK), veil = mix(VEIL_CLEAR, VEIL_MILKY, scatter);
  let light = vec3(0), seen = float(1), cloud = float(0.5);
  for (let index = 0; index < Math.min(layers, DEPTHS.length); index += 1) {
    const deep = DEPTHS[index], salt = vec3(0.37, 0.61, 0.83).mul(index * 1.7);
    const at = iceBend(point.add(into.mul(deep).div(sink))).add(salt).div(TILE * (1 + TILE_GROWTH * index));
    const inside = structureAt(structure, at, weights, index * 1.17 + 0.2);
    if (index === 0) cloud = inside.a;
    // Threads lie in bundles; where the ice broke they are everywhere.
    const many = smoothstep(0.36, 0.62, cloud).mul(0.75).add(fracture);
    const fibre = smoothstep(0.08, 0.75, inside.r).mul(many), sheet = inside.g.mul(many.mul(0.6).add(0.4));
    const bubble = inside.b.mul(bubbles);
    const crack = fibre.mul(1.1).add(sheet).add(bubble);
    light = light.add(exp(absorption.mul(-2.2 * deep)).mul(crack).mul(seen).mul(index === 0 ? 1.25 : 1));
    seen = seen.mul(clamp(crack.mul(0.6), 0, 0.8).oneMinus()).mul(exp(veil.mul(-(DEPTHS[index + 1] ?? deep) + deep)));
  }
  return { light: light.mul(crackGain).mul(near.mul(0.7).add(0.3)), cloud };
}
