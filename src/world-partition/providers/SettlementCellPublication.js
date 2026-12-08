import { settlementCoverageDraws, settlementDrawEvidence, visibleSettlementDraws } from './SettlementDrawEvidence.js';

/** Conservative footprint intersection in canonical world coordinates. */
export function settlementsTouchingCell(field, bounds, tileSize) {
  const x = (bounds.minX + bounds.maxX) * 0.5;
  const z = (bounds.minZ + bounds.maxZ) * 0.5;
  const radius = Math.hypot(bounds.maxX - x, bounds.maxZ - z);
  return field.entriesNear(x / tileSize, -z / tileSize, radius / tileSize)
    .map(({ entry }) => entry)
    .filter(({ settlement, reachCells }) => {
      const sx = settlement.cellX * tileSize, sz = -settlement.cellZ * tileSize;
      const distance = Math.hypot(Math.max(bounds.minX - sx, 0, sx - bounds.maxX),
        Math.max(bounds.minZ - sz, 0, sz - bounds.maxZ));
      return distance <= reachCells * tileSize;
    });
}

function visibleChild(mesh, root) {
  return Boolean(mesh?.visible && mesh.parent === root && root?.visible);
}

function proceduralDrawEvidence(view, site, town, districts, detailed) {
  const meshes = new Set();
  let missing = 0;
  const addCoverage = coverage => {
    const result = settlementCoverageDraws(view, coverage);
    missing += result.missing;
    for (const mesh of result.meshes) meshes.add(mesh);
  };
  if (districts) {
    const wholeVisible = visibleChild(town?.wholeMesh, town?.mesh);
    for (const district of districts) {
      if (district.detail) addCoverage(site?.districtCoverage?.get(district.key));
      if (district.proxy) {
        const proxySource = wholeVisible ? town.wholeMesh : town.districts.find(d => d.key === district.key)?.mesh;
        for (const mesh of visibleSettlementDraws(proxySource)) meshes.add(mesh);
      }
    }
  } else if (detailed) addCoverage(site?.buildingCoverage);
  else if (visibleChild(town?.mesh, view.skyline?.root)) {
    for (const mesh of visibleSettlementDraws(town.mesh)) meshes.add(mesh);
  }
  if (site?.pavingReady && visibleChild(site.paving, view.pavingRoot)) {
    for (const mesh of visibleSettlementDraws(site.paving)) meshes.add(mesh);
  }
  return settlementDrawEvidence(view.terrainView, [...meshes], missing);
}

function proceduralRepresentation(view, id) {
  const skyline = view.skyline;
  const town = skyline?.towns.get(id);
  const site = view.sites?.get(id);
  const detailed = skyline?.isDrawn?.(id) === true;
  if (town?.districts?.length) {
    const rootVisible = visibleChild(town.mesh, skyline.root);
    const wholeVisible = rootVisible && visibleChild(town.wholeMesh, town.mesh);
    const districts = town.districts.map(district => ({
      key: district.key,
      detail: skyline.isDistrictDrawn?.(id, district.key) === true,
      proxy: wholeVisible || (rootVisible && visibleChild(district.mesh, town.mesh)),
    }));
    return { representation: districts.every(d => d.detail || d.proxy) ? 'districts' : 'pending',
      districts, detail: detailed, paving: Boolean(site?.pavingReady),
      drawEvidence: proceduralDrawEvidence(view, site, town, districts, detailed) };
  }
  const drawEvidence = proceduralDrawEvidence(view, site, town, null, detailed);
  if (detailed) return { representation: 'detail', detail: true, paving: true, drawEvidence };
  if (visibleChild(town?.mesh, skyline?.root)) return { representation: 'skyline', detail: false, paving: Boolean(site?.pavingReady), drawEvidence };
  return { representation: 'pending', detail: false, paving: Boolean(site?.pavingReady) };
}

function kitRepresentation(streamer, id, terrain) {
  const town = streamer.towns.get(id);
  const group = town?.mesh?.group;
  return { representation: visibleChild(group, streamer.scene) ? 'kit-town' : 'pending',
    selectionPending: Boolean(town?.selectionJob),
    collisionRegisteredAtPublication: town && streamer.collisionSource?.owners
      ? streamer.collisionSource.owners.has(streamer.ownerId(id)) : null,
    drawEvidence: settlementDrawEvidence(terrain, visibleChild(group, streamer.scene) ? visibleSettlementDraws(group) : []) };
}

/** Settlement-level representation evidence mapped to every intersected cell.
 * A skyline is not proof of near-detail, collision or completed GPU work.
 */
export function settlementCellPublication(view, cell) {
  const terrain = view?.terrainView;
  const store = terrain?.worldStore;
  const streamer = terrain?.townRuntime?.streamer;
  const generator = store?.generator;
  // Read the registry already installed by the preparation service. Never build it in QA.
  const field = generator?.settlementField;
  if (generator && (streamer ?? view).generator !== generator) {
    return { ready: null, scope: 'partial-cell', reason: 'settlement-renderer-generation-pending', settlements: [] };
  }
  if (field === null && generator) {
    return { ready: true, scope: 'partial-cell', reason: 'no-settlement-field', settlements: [] };
  }
  if (!field || !cell.bounds || !(store.tileSize > 0)) {
    return { ready: null, scope: 'partial-cell', reason: 'settlement-registry-unavailable', settlements: [] };
  }
  const settlements = settlementsTouchingCell(field, cell.bounds, store.tileSize).map(({ settlement }) => ({
    id: settlement.id,
    ...(streamer ? kitRepresentation(streamer, settlement.id, terrain) : proceduralRepresentation(view, settlement.id)),
  }));
  return { ready: settlements.length === 0 ? true : null, scope: 'partial-cell', settlements,
    reason: settlements.length === 0 ? 'no-settlements-in-cell' : 'settlement-representation-evidence' };
}
