/** Stable settlement-local districts; independent of floating-origin rebases. */
export const DISTRICT_LOD = Object.freeze({
  cellMetres: 96,
  minBuildings: 96,
});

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

/** Distance to the actual proxy bounds, not the district centre. */
export function districtWantsProxy(sphere, centre, focus, previous, settings) {
  const [x, , z] = sphere.center;
  const distance = Math.max(0, Math.hypot(centre.x + x - focus.x, centre.z + z - focus.z) - sphere.radius);
  return distance >= (previous ? settings.nearMetres : settings.farMetres);
}

export function updateDistrictTargets(site, town, focus, settings) {
  const wasEnabled = Boolean(site.districtEnabled);
  site.districtEnabled = Boolean(settings?.enabled && town?.districts?.length);
  if (!wasEnabled && !site.districtEnabled) return false;
  const previous = site.districtTargets ?? new Set();
  const next = new Set();
  for (const district of site.districtEnabled ? town.districts : []) {
    if (districtWantsProxy(district.sphere, town.centre, focus, previous.has(district.key), settings)) next.add(district.key);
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
    keys.add(range.key);
    vertexStart += range.vertexCount;
    indexStart += range.indexCount;
  }
  return vertexStart * 3 === arrays.positions.length && indexStart === arrays.indices.length;
}
