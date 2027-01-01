import { Fn, If, Loop, dot, float, int, min, normalize, positionWorld, vec3 } from 'three/tsl';
import { streetAirUniforms } from './streetAir.js';

/** The lamps nearest the eye that damp stone gives back: farther ones are too small to see in it. */
const LAMPS = 6;
/** How tight the glint is, how far from a lamp it gives out (metres), and how strong it is. */
const TIGHTNESS = 48;
const REACH = 14;
const STRENGTH = 9;

/**
 * Evening damp on paving: each stone that leans the right way gives back the lamps near it, as the cobbles of the
 * Texture Lab's village lane do. Light to add to a material; nothing while no lamp burns.
 *
 * @param {object} normal the surface's own normal in world space, relief and all
 * @param {object} damp 0 dry … 1 wet
 */
export function lampGlint(normal, damp) {
  const { lamps, lampCount, lampColour, eye } = streetAirUniforms;
  return Fn(() => {
    const sent = float(0).toVar();
    If(lampCount.greaterThan(0), () => {
      const facing = normalize(normal).toVar();
      const back = normalize(eye.sub(positionWorld)).toVar();
      Loop(min(lampCount, int(LAMPS)), ({ i }) => {
        const source = lamps.element(i);
        const to = source.xyz.sub(positionWorld).toVar();
        const square = dot(to, to).toVar();
        const half = normalize(to.div(square.sqrt()).add(back));
        const window = square.div(REACH * REACH).oneMinus().max(0);
        sent.addAssign(dot(facing, half).max(0).pow(TIGHTNESS).mul(window.mul(window)).div(square.add(2)).mul(source.w));
      });
    });
    return vec3(lampColour).mul(sent).mul(damp).mul(STRENGTH);
  })();
}
