import {
  Fn, If, cameraPosition, cameraViewMatrix, cameraWorldMatrix, distance, float, normalize, oneMinus, positionWorld, property,
  smoothstep, vec3, vec4,
} from 'three/tsl';
import { reliefUvNode } from '../../render/realism/relief/reliefNode.js';

/** Metres between the taps that read a slope. */
const SLOPE_STEP = 0.02;
/** The flattest view the march follows, as the cosine to the normal, and the band it fades over above that. */
const GRAZING = 0.18;
const GRAZING_FADE = [0.08, 0.24];
/** The steepest slope the light sees: a scan steps from one texel to the next. */
const MAX_SLOPE = 1.2;

/**
 * Relief on the terrain close to the eye: rock faces and paths hand it their height, it hands back how far
 * along the surface the eye's ray strikes, and gathers the slopes for the light. One march serves every
 * projection a surface blends, since the way along it is a vector in the world, not in one texture's frame.
 *
 * @param {object | null} settings `groundRelief` of config/walking-view.yaml; null builds nothing
 * @param {object | null} normal the ground's view-space normal
 */
export function createTerrainGroundRelief(settings, normal) {
  if (!settings || !normal) return null;
  const slopes = property('vec3', 'groundReliefSlopes');
  return {
    /** Clears the gathered slopes. Before any other call, in the colour's flow. */
    begin(color) {
      return Fn(() => {
        slopes.assign(vec3(0));
        return color;
      })();
    },

    /**
     * Inside a `Fn`. Every height tap keeps the caller's fixed gradients: the way along the surface comes from a
     * loop, and its screen derivatives are noise.
     *
     * @param {object} options
     * @param {{ depthMeters: number, shading: number }} options.surface
     * @param {object} options.weight 0..1 how much of the surface is here
     * @param {(shift: object) => object} options.heightAt height 0..1 at a shift in metres (vec3, world axes)
     * @returns {object} vec3 metres along the surface to what the eye sees
     */
    march({ surface, weight, heightAt }) {
      const shift = vec3(0).toVar();
      const near = oneMinus(smoothstep(settings.nearMeters, settings.farMeters, distance(cameraPosition, positionWorld)))
        .mul(weight).toVar();
      If(near.greaterThan(0.001), () => {
        const up = normalize(cameraWorldMatrix.mul(vec4(normal, 0)).xyz).toVar();
        const eye = normalize(cameraPosition.sub(positionWorld)).toVar();
        const facing = eye.dot(up).toVar();
        const depth = near.mul(smoothstep(...GRAZING_FADE, facing)).mul(surface.depthMeters).toVar();
        const along = eye.div(facing.max(GRAZING)).sub(up).mul(depth).toVar();
        shift.assign(reliefUvNode({
          uv: vec3(0), offset: along, simple: float(0), march: float(1),
          layers: settings.steps, refinements: settings.refinements, heightAt,
        }));
        const here = heightAt(shift).toVar();
        const slope = vec3(...['x', 'y', 'z'].map((axis) => heightAt(shift.add(vec3(
          axis === 'x' ? SLOPE_STEP : 0, axis === 'y' ? SLOPE_STEP : 0, axis === 'z' ? SLOPE_STEP : 0,
        ))).sub(here))).mul(near.mul(surface.depthMeters * surface.shading / SLOPE_STEP)).toVar();
        slopes.addAssign(slope.sub(up.mul(slope.dot(up))));
      });
      return shift;
    },

    /** The final normal, leaning with the slopes gathered by the colour; none under `cover` (0..1). */
    lean(node, cover) {
      const seen = slopes.mul(oneMinus(cover)).toVar();
      const capped = seen.mul(float(MAX_SLOPE).div(seen.length().max(MAX_SLOPE)));
      return normalize(node.sub(cameraViewMatrix.mul(vec4(capped, 0)).xyz));
    },
  };
}
