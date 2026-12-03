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
  site.districtEnabled = Boolean(settings?.enabled && town?.districts?.length);
  const previous = site.districtTargets ?? new Set();
  const next = new Set();
  for (const district of site.districtEnabled ? town.districts : []) {
    if (districtWantsProxy(district.sphere, town.centre, focus, previous.has(district.key), settings)) next.add(district.key);
  }
  const changed = previous.size !== next.size || [...next].some((key) => !previous.has(key));
  site.districtTargets = next;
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
