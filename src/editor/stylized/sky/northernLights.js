import { clamp, color, exp, int, mix, sin, smoothstep, texture, time, vec2, vec3 } from 'three/tsl';
import { WORLD_NOISE_LAYERS } from '../worldNoiseLayout.js';
import { acquireWorldNoise } from '../worldNoise.js';

/** A ribbon's wander, in tiles per overhead unit and tiles a second. */
const WANDER = { scale: 0.14, rate: 0.008 };
/** Its rays, read along the curtain: some dozens across the sky. */
const RAYS = { scale: 1, rate: 0.0086 };
/** Texture tiles between the two curtains' patches. */
const PHASE_SPREAD = 0.37;
const CURTAINS = [[0, 0], [0.9, 2.4]];

const tap = (at, layer) => texture(acquireWorldNoise().texture, at).depth(int(WORLD_NOISE_LAYERS[layer]));

/**
 * The light of two curtains across the northern sky: ribbons that wander on the macro layer's slow Perlin (R), rayed
 * along their length by the bright side of the sky layer's turbulent filaments (B).
 *
 * @param {object} sky
 * @param {object} sky.overhead the dome flattened to a plane, y towards the south
 * @param {object} sky.height 0 at the horizon, 1 straight up
 * @param {{ color: string, crown: string, strength: number }} sky.look
 */
export function northernLightsNode({ overhead, height, look }) {
  let light = vec3(0);
  for (const [offset, phase] of CURTAINS) {
    const patch = phase * PHASE_SPREAD;
    const wander = tap(vec2(overhead.x.mul(WANDER.scale), time.mul(WANDER.rate).add(patch)), 'macro').r;
    const line = sin(overhead.x.mul(0.7).add(time.mul(0.03)).add(phase)).mul(0.5).add(wander.sub(0.5).mul(0.6)).sub(1.1 + offset);
    const across = overhead.y.sub(line), ribbon = exp(across.mul(across).mul(-9));
    const rays = tap(vec2(overhead.x.mul(RAYS.scale).add(patch), time.mul(RAYS.rate)), 'sky').b.oneMinus();
    const curtain = ribbon.mul(rays.mul(0.75).add(0.25)).mul(smoothstep(0.06, 0.3, height));
    light = light.add(mix(color(look.color), color(look.crown), clamp(across.mul(1.6).add(0.3), 0, 1)).mul(curtain).mul(look.strength));
  }
  return light;
}
