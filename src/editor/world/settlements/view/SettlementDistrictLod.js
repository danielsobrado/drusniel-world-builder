import {
  projectedScreenErrorPixelsAt,
  wantsHlodProxyByScreenError,
} from '../../../stylized/lod/projectedLod.js';

/** Stable settlement-local districts; independent of floating-origin rebases. */
export const DISTRICT_LOD = Object.freeze({
  cellMetres: 96,
  minBuildings: 96,
  defaultGeometricError: 2.2,
});

const WORLD_SPHERE_SCRATCH = { x: 0, y: 0, z: 0 };

export function districtKey(x, z) {
  return `${Math.floor(x / DISTRICT_LOD.cellMetres)},${Math.floor(z / DISTRICT_LOD.cellMetres)}`;
}

export function partitionDistricts(buildings) {
  const districts = new Map();
  for (const building of buildings) {
    const key = districtKey(building.x, building.z);
    if (!districts.has(key)) districts.set(key, []);
    districts.get(key).push(building);
  }
  return [...districts].sort(([a], [b]) => a.localeCompare(b));
}

/**
 * Selects proxy vs detailed representation for a district.
 * When `viewContext` supplies `{ camera, viewportHeight }` and `settings.maxScreenErrorPixels > 0`,
 * selects via unified screen-space geometric error (SSE) with symmetric hysteresis and a near-street
 * minimum distance guard; otherwise falls back to fixed `nearMetres` / `farMetres` hysteresis.
 */
export function districtWantsProxy(sphere, centre, focus, previous, settings, viewContext = null) {
  const [x, y, z] = sphere.center;
  const distance = Math.max(0, Math.hypot(centre.x + x - focus.x, centre.z + z - focus.z) - sphere.radius);

  if (
    viewContext?.camera
    && viewContext.viewportHeight > 0
    && Number.isFinite(settings?.maxScreenErrorPixels)
    && settings.maxScreenErrorPixels > 0
  ) {
    const minNearFloor = Number.isFinite(settings.nearMetres) ? settings.nearMetres * 0.65 : 0;
    if (distance < minNearFloor) return false;
    const originX = viewContext.origin?.x ?? 0;
    const originZ = viewContext.origin?.z ?? 0;
    WORLD_SPHERE_SCRATCH.x = centre.x + x - originX;
    WORLD_SPHERE_SCRATCH.y = y;
    WORLD_SPHERE_SCRATCH.z = centre.z + z - originZ;
    const geomError = Number.isFinite(viewContext.geometricError) && viewContext.geometricError > 0
      ? viewContext.geometricError
      : DISTRICT_LOD.defaultGeometricError;
    const pixelError = projectedScreenErrorPixelsAt(
      viewContext.camera,
      WORLD_SPHERE_SCRATCH,
      sphere.radius,
      geomError,
      viewContext.viewportHeight,
    );
    return wantsHlodProxyByScreenError({
      pixelError,
      maxScreenErrorPixels: settings.maxScreenErrorPixels,
      previousProxy: Boolean(previous),
      hysteresisRatio: settings.hysteresisRatio ?? 0.15,
    });
  }

  return distance >= (previous ? settings.nearMetres : settings.farMetres);
}

export function updateDistrictTargets(site, town, focus, settings, viewContext = null) {
  const wasEnabled = Boolean(site.districtEnabled);
  site.districtEnabled = Boolean(settings?.enabled && town?.districts?.length);
  if (!wasEnabled && !site.districtEnabled) return false;
  const previous = site.districtTargets ?? new Set();
  const next = new Set();
  for (const district of site.districtEnabled ? town.districts : []) {
    const ctx = viewContext
      ? { ...viewContext, geometricError: district.geometricError ?? town.geometricError }
      : null;
    if (districtWantsProxy(district.sphere, town.centre, focus, previous.has(district.key), settings, ctx)) {
      next.add(district.key);
    }
  }
  const changed = wasEnabled !== site.districtEnabled || previous.size !== next.size || [...next].some((key) => !previous.has(key));
  site.districtTargets = next;
  if (wasEnabled !== site.districtEnabled) site.districtCoverage = null;
  if (changed && site.districtCoverage) {
    for (const key of new Set([...previous, ...next])) {
      if (previous.has(key) !== next.has(key)) site.districtCoverage.delete(key);
    }
  }
  return changed;
}

export function placementDistrictKey(site, placement) {
  return placement.districtKey ?? districtKey(placement.x - site.centre.x, site.centre.z - placement.z);
}

/** Validate the worker's contiguous district ranges without copying geometry. */
export function validDistrictRanges(arrays) {
  if (!Array.isArray(arrays.districts)) return arrays.districts === undefined;
  if (!arrays.districts.length) return true;
  let vertexStart = 0, indexStart = 0;
  const keys = new Set();
  for (const range of arrays.districts) {
    if (typeof range.key !== 'string' || keys.has(range.key) || range.vertexStart !== vertexStart || range.indexStart !== indexStart
      || !Number.isInteger(range.vertexCount) || range.vertexCount <= 0 || !Number.isInteger(range.indexCount)
      || range.indexCount <= 0 || range.indexCount % 3 !== 0 || !Number.isFinite(range.sphere?.radius)
      || range.sphere.radius < 0 || !Array.isArray(range.sphere.center) || range.sphere.center.length !== 3
      || !range.sphere.center.every(Number.isFinite)) return false;
    if (range.geometricError !== undefined && (!Number.isFinite(range.geometricError) || range.geometricError <= 0)) {
      return false;
    }
    keys.add(range.key);
    vertexStart += range.vertexCount;
    indexStart += range.indexCount;
  }
  return vertexStart * 3 === arrays.positions.length && indexStart === arrays.indices.length;
}
