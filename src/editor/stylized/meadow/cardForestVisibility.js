import { sampleWorldSurfaceContextCpu } from '../worldSurfaceContext/WorldSurfaceContextState.js';
import { FOREST_CANOPY } from './cardVisibilityReach.js';

/**
 * Vegetation response V08, forest proof: the outer meadow card band is occluded when every
 * sightline across the view (plus a turn margin) runs through closed canopy for the whole
 * sampled reach, and the eye stands below that canopy. Canopy under the camera alone never
 * proves anything; a clearing, a gap or a road on any ray, an eye above the crowns, or a
 * sample outside the valid World Surface Context window gives no proof.
 *
 * Returns `true` (occluded), `false` (a sightline is open) or `undefined` (no data).
 * Render-space coordinates, as the WSC window is centred on the render origin.
 */
export const FOREST_SIGHTLINES = Object.freeze({
  rays: 9,
  stepMetres: 8,
  reachMetres: 48,
  marginRadians: 0.26,
  maxEyeAboveGroundMetres: 6,
});

function horizontalHalfAngle(camera) {
  if (!camera?.isPerspectiveCamera || !(camera.fov > 0) || !(camera.aspect > 0)) return null;
  return Math.atan(Math.tan((camera.fov * Math.PI) / 360) * camera.aspect);
}

export function forestSightlinesOccluded(camera, { sample = sampleWorldSurfaceContextCpu, lines = FOREST_SIGHTLINES } = {}) {
  const half = horizontalHalfAngle(camera);
  if (half === null) return undefined;
  const { x, y, z } = camera.position;
  const at = (px, pz) => sample(px, pz, { canonical: false });
  const ground = at(x, z);
  if (!ground.valid) return undefined;
  if (y - ground.height > lines.maxEyeAboveGroundMetres) return false;
  const e = camera.matrixWorld.elements;
  const heading = Math.atan2(-e[8], -e[10]);
  if (!Number.isFinite(heading) || (e[8] === 0 && e[10] === 0)) return undefined;
  const spread = half + lines.marginRadians;
  for (let i = 0; i < lines.rays; i++) {
    const angle = heading - spread + (2 * spread * i) / (lines.rays - 1);
    const dx = Math.sin(angle), dz = Math.cos(angle);
    for (let d = lines.stepMetres; d <= lines.reachMetres; d += lines.stepMetres) {
      const s = at(x + dx * d, z + dz * d);
      if (!s.valid) return undefined;
      if (!(s.canopy >= FOREST_CANOPY)) return false;
    }
  }
  return true;
}

/** The view's forest signal source for `createCardVisibility().addSignalSource`. */
export function forestCardSource(view, options) {
  return camera => {
    if (view.terrainView?.interiorCells?.budget?.active) return {};
    const occluded = forestSightlinesOccluded(camera, options);
    return occluded === undefined ? {} : { outerBandOccluded: occluded };
  };
}
