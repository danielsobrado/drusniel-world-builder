import * as THREE from 'three/webgpu';

/** Material keys that shine by themselves: a place colours them, and they shade nothing round them. */
export const GLOWING = new Set(['glow', 'crystal', 'fungus']);
/** Of those, the ones no other light falls on. */
export const UNLIT = new Set(['glow', 'crystal']);

const linear = (tint) => { const { r, g, b } = new THREE.Color(tint); return [r, g, b]; };

/**
 * Gives everything that glows in a place its own colours. Glowing props are written in three reference
 * colours; a place names what stands for each, and colours painted on a geometry are shifted the same way,
 * keeping their brightness and their pale parts pale. Any other colour is left as it is asked for.
 */
export class GlowTone {
  /** @param {Record<string, string>} swaps reference colour → the place's own */
  constructor(swaps) {
    this.swaps = new Map(Object.entries(swaps).map(([from, to]) => [from.toLowerCase(), to]));
    this.hues = [...this.swaps].map(([from, to]) => {
      const own = linear(to), peak = Math.max(...own);
      return { from: GlowTone.#chroma(linear(from)), to: own.map((channel) => channel / peak) };
    });
  }

  static #chroma(color) {
    const peak = Math.max(...color) || 1, low = Math.min(...color) / peak, spread = 1 - low || 1;
    return color.map((channel) => (channel / peak - low) / spread);
  }

  /** The place's colour for a named tint. */
  tint(tint) {
    return (typeof tint === 'string' && this.swaps.get(tint.toLowerCase())) || tint;
  }

  /** Shifts linear RGB triples in place. */
  paint(colors) {
    for (let index = 0; index < colors.length; index += 3) {
      const color = [colors[index], colors[index + 1], colors[index + 2]], peak = Math.max(...color);
      if (!(peak > 0)) continue;
      const depth = 1 - Math.min(...color) / peak;
      if (depth < 0.02) continue;
      const own = GlowTone.#chroma(color);
      let best = this.hues[0], least = Infinity;
      for (const hue of this.hues) {
        const away = hue.from.reduce((sum, channel, axis) => sum + (channel - own[axis]) ** 2, 0);
        if (away < least) [best, least] = [hue, away];
      }
      for (let axis = 0; axis < 3; axis += 1) colors[index + axis] = peak * (1 - depth + depth * best.to[axis]);
    }
  }
}
