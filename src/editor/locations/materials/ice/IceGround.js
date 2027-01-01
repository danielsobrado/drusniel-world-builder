import { color, dot, float, mix, normalize, smoothstep, texture, vec2, vec3 } from 'three/tsl';
import { geometryNormal } from '../LocationShading.js';
import { NOISE, planarNoise } from '../locationNoise.js';

/** Metres a tile of the pebbles spans, how steep they are, and how far apart their height is read for it (of a tile). */
const PEBBLE_TILE = 1.25, PEBBLE_RELIEF = 0.75, PEBBLE_STEP = 1 / 256;

/**
 * What ice is like where things come to rest on it: level ground is dark, wet and clear, with gravel frozen into
 * it where sediment came to rest.
 *
 * @param {{ albedo: Node, normal: Node, roughness: Node }} surface
 * @param {object} options
 * @param {{ color: string, share: number, gravel: number, gravelColor: string }} options.profile
 * @returns {{ albedo: Node, normal: Node, roughness: Node, dirt: Node }}
 */
export function iceGround({ albedo, normal, roughness }, { profile, ripple, point, level, sediment, polish, cloud, speck, near }) {
  const wet = level.mul(profile.share);
  // Cracks and pale threads of the ice below keep showing through the dark.
  const floorAlbedo = color(profile.color).mul(cloud.mul(0.9).add(0.55)).add(albedo.mul(0.14));
  albedo = mix(albedo, floorAlbedo, wet);
  roughness = mix(roughness, float(0.14).add(speck.mul(0.1)), wet);

  const at = point.xz.div(PEBBLE_TILE), stone = texture(ripple, at).a;
  const lies = planarNoise(NOISE.patch, point.xz.mul(0.5)).add(planarNoise(NOISE.fbm, point.xz.mul(2.1)).mul(0.6))
    .add(sediment.mul(0.55)).add(profile.gravel - 0.55).sub(polish.mul(0.6));
  // Stones thin out toward the edge of their patch: only the tallest of them stand out of the ice there.
  const pebbles = smoothstep(0, 0.1, stone.sub(smoothstep(0.14, -0.06, lies))).mul(level);
  const tone = planarNoise(NOISE.grit, point.xz.mul(9)).mul(0.9).add(1);
  const gravel = color(profile.gravelColor).mul(stone.mul(0.9).add(0.35)).mul(tone);
  const bulge = vec3(texture(ripple, at.add(vec2(PEBBLE_STEP, 0))).a.sub(stone), 0, texture(ripple, at.add(vec2(0, PEBBLE_STEP))).a.sub(stone))
    .mul(PEBBLE_RELIEF / (PEBBLE_STEP * 22)).mul(near).negate();

  return {
    albedo: mix(albedo, gravel, pebbles),
    normal: normalize(mix(normal, geometryNormal.add(bulge.sub(geometryNormal.mul(dot(bulge, geometryNormal)))), pebbles)),
    roughness: mix(roughness, float(0.68), pebbles),
    dirt: pebbles.mul(0.8),
  };
}
