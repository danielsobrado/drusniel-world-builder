import { vegetationResponseEnabled, vegetationResponseSettings, markVegetationResponseConsumer } from '../forest/vegetationResponse.js';
import { sampleWorldSurfaceContextCpu } from '../worldSurfaceContext/WorldSurfaceContextState.js';
import { CardVisibilityReach } from './cardVisibilityReach.js';

/** A turn faster than this (radians per second) restores full reach at once. */
export const FAST_TURN_RADIANS_PER_SECOND = 2.5;
/** A camera jump longer than this in one update is a teleport or cut. */
export const CUT_METRES = 40;

/**
 * The view's V08 adapter: reads the camera once per update, gathers the visibility
 * signals that have a provider and feeds `CardVisibilityReach`. Null while V08 is off.
 *
 * Valid canopy comes from the World Surface Context under the camera. Outer-band
 * occlusion, fog transmittance at the cutoff, town occlusion and the indoor sightline
 * certificate come only from registered providers (`addSignalSource`); with none
 * registered they are missing, and missing data keeps full reach.
 */
export function createCardVisibility() {
  if (!vegetationResponseEnabled('V08')) return null;
  markVegetationResponseConsumer('V08', 'meadowCards');
  const reach = new CardVisibilityReach(() => vegetationResponseSettings().cards);
  const sources = [];
  let last = null;
  const forward = { x: 0, z: 0 };
  return {
    reach,
    /** @param {(camera: object) => object} source returns any of the reach signals */
    addSignalSource(source) {
      sources.push(source);
    },
    update(timestampMs, camera) {
      const position = camera.position;
      const elements = camera.matrixWorld.elements;
      forward.x = -elements[8];
      forward.z = -elements[10];
      const heading = Math.atan2(forward.x, forward.z);
      let dt = 0, restoreNow = false;
      if (last) {
        dt = Math.max(0, (timestampMs - last.time) / 1000);
        const turn = Math.abs(Math.atan2(Math.sin(heading - last.heading), Math.cos(heading - last.heading)));
        const jump = Math.hypot(position.x - last.x, position.z - last.z);
        restoreNow = jump > CUT_METRES || (dt > 0 && turn / dt > FAST_TURN_RADIANS_PER_SECOND);
      }
      last = { time: timestampMs, heading, x: position.x, z: position.z };
      const context = sampleWorldSurfaceContextCpu(position.x, position.z, { canonical: false });
      const signals = { canopy: context.validity > 0 ? context.canopy : Number.NaN, restoreNow };
      for (const source of sources) {
        const sample = source(camera);
        restoreNow ||= sample?.restoreNow === true;
        Object.assign(signals, sample);
      }
      signals.restoreNow = restoreNow || signals.restoreNow === true;
      return reach.update(dt, signals);
    },
  };
}
