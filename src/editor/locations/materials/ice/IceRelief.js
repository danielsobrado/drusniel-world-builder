import { clamp, dot, float, mix, normalize, sin, smoothstep, texture, vec3 } from 'three/tsl';
import { bakedDirection, geometryNormal } from '../LocationShading.js';
import { NOISE, locationNoise } from '../locationNoise.js';

/** What the ripple map's slope reads where the ice is flat. */
const FLAT = 0.498;
/** Finer cups on the large ones: metres a tile of the map spans, their share of its slope, and whether only seen near (those are never worn: a wall at arm's length needs them). */
const FINER = [{ tile: 3.4, share: 0.36, near: false }, { tile: 0.9, share: 0.2, near: true }];
/** Cups run longer along the flow than up the wall. */
const STRETCH = vec3(0.72, 1, 0.72);
/** Least and most of its cups a stretch of wall keeps: melt has washed some of it smooth. */
const WORN = [0.55, 1.2];
/** How strongly a cup's side is lit or shaded by the way it faces, and the darkest and brightest that gets. */
const CONTRAST = 1.5, DARKEST = 0.3, BRIGHTEST = 1.85;
/** Light in the bottom of a cup, where only what the ice itself lets through arrives. */
const HOLLOW = vec3(0.5, 0.72, 0.87);

/** Bends straight runs into long waves, so that the tiles of a map never line up. */
export function iceBend(p) {
  return p.add(vec3(
    sin(p.z.mul(0.9).add(sin(p.y.mul(1.3)).mul(0.7))),
    sin(p.x.mul(0.8).add(p.z.mul(0.6))),
    sin(p.y.mul(0.9).add(1.3)).add(sin(p.x.mul(1.7).add(p.z.mul(0.5))).mul(0.5)),
  ).mul(vec3(0.3, 0.3, 0.4)));
}

/** The ripple map laid on from three sides: `push` is its slope as a push on the normal, `high` its height. */
function cups(ripple, p, weights) {
  const x = texture(ripple, p.zy), y = texture(ripple, p.xz.add(0.37)), z = texture(ripple, p.xy.add(0.71));
  const sx = x.xy.sub(FLAT).mul(weights.x), sy = y.xy.sub(FLAT).mul(weights.y), sz = z.xy.sub(FLAT).mul(weights.z);
  return { push: vec3(sy.x.add(sz.x), sx.y.add(sz.y), sx.x.add(sy.y)), high: x.z.mul(weights.x).add(y.z.mul(weights.y)).add(z.z.mul(weights.z)) };
}

/**
 * The cups and crisp rims that melt leaves on ice, from a map instead of the mesh, and the light and shade they
 * make: each side of a cup is lit by the way it faces, which a light baked at the vertices cannot show.
 *
 * @param {object} options
 * @param {Texture} options.ripple
 * @param {{ size: number, depth: number }} options.scallop metres a tile of the large cups spans, strength of their slope
 * @param {Node} options.smooth 1 where running water has polished the cups away
 * @param {Node} options.near 1 close to the camera
 * @param {boolean} [options.fine] whether the finest cups are drawn
 */
export function iceRelief({ ripple, point, weights, scallop, smooth, near, fine = true }) {
  const bent = iceBend(point), large = cups(ripple, bent.mul(STRETCH).div(scallop.size), weights);
  const worn = mix(float(WORN[0]), float(WORN[1]), smoothstep(-0.12, 0.16, locationNoise(NOISE.broad, point.mul(0.17))));
  let push = large.push.mul(worn), high = large.high;
  for (const { tile, share, near: onlyNear } of FINER) {
    if (onlyNear && !fine) continue;
    const small = cups(ripple, point.add(tile).div(tile), weights);
    push = push.add(small.push.mul(onlyNear ? near.mul(share) : worn.mul(share)));
    if (!onlyNear) high = high.mul(0.75).add(small.high.mul(0.25));
  }
  const kept = smooth.mul(-0.75).add(1);
  const slope = push.mul(scallop.depth).mul(kept);
  const normal = normalize(geometryNormal.sub(slope.sub(geometryNormal.mul(dot(slope, geometryNormal)))));
  const toLight = normalize(bakedDirection.add(vec3(0, 0.45, 0)));
  const lit = clamp(dot(normal.sub(geometryNormal), toLight).mul(CONTRAST).add(1), DARKEST, BRIGHTEST);
  const sunk = mix(HOLLOW, vec3(1), smoothstep(0.02, 0.5, high.add(smooth.mul(0.4))));
  return { normal, high, shade: sunk.mul(lit) };
}
