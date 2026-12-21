// P6 TSL relief node: the reliefReference.js march as real control flow. Zero simple
// and march weights skip every height tap, a zero march weight skips the loop, and
// every tap uses the original laid UV's gradients (computed before any branch).
import { Break, Fn, If, Loop, float, int, mix } from 'three/tsl';

/**
 * @param {{ uv: any, offset: any, simple: any, march: any, layers: any, refinements: number,
 *   heightAt: (uv: any) => any }} input `heightAt` samples normalized height with the
 *   host's fixed gradients (texture(...).grad(dFdx(uv0), dFdy(uv0)))
 * @returns UV node
 */
export function reliefUvNode({ uv, offset, simple, march, layers, refinements, heightAt }) {
  const depthAt = (t) => float(1).sub(heightAt(uv.sub(offset.mul(t))).clamp(0, 1));
  return Fn(() => {
    const result = uv.toVar('reliefUv');
    If(simple.add(march).greaterThan(0), () => {
      const depth0 = depthAt(float(0)).toVar('reliefDepth0');
      result.assign(mix(uv, uv.sub(offset.mul(depth0)), simple));
      If(march.greaterThan(0), () => {
        const lo = float(0).toVar('reliefLo');
        const hi = float(0).toVar('reliefHi');
        If(depth0.greaterThan(0), () => {
          hi.assign(1);
          const count = float(layers);
          Loop({ start: int(1), end: int(layers), type: 'int', condition: '<=' }, ({ i }) => {
            const t = float(i).div(count).toVar();
            If(t.greaterThanEqual(depthAt(t)), () => {
              hi.assign(t);
              Break();
            });
            lo.assign(t);
          });
          Loop(refinements, () => {
            const t = lo.add(hi).mul(0.5).toVar();
            If(t.greaterThanEqual(depthAt(t)), () => {
              hi.assign(t);
            }).Else(() => {
              lo.assign(t);
            });
          });
        });
        const tHit = lo.add(hi).mul(0.5);
        result.assign(mix(result, uv.sub(offset.mul(tHit)), march));
      });
    });
    return result;
  })();
}
