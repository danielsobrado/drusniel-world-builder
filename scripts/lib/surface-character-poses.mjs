/** In-page searches for the surface character close-ups. Each runs alone inside `page.evaluate`. */

/** The nearest full-size trunk and shrub to the current view, as close camera poses. */
export function findPlantPoses({ x, z, yaw }) {
  const surface = window.__editor.stylizedSurface;
  const collect = (view, prefix, wanted) => {
    const found = [];
    view.root.traverse((mesh) => {
      if (!mesh.isInstancedMesh || !mesh.visible || !mesh.name.startsWith(prefix) || !wanted(mesh.geometry)) return;
      const matrix = mesh.instanceMatrix.array, dither = mesh.geometry.getAttribute('instanceDither')?.array;
      for (let i = 0; i < mesh.count; i += 1) {
        if (dither && dither[i * 3] < 1) continue;
        const o = i * 16;
        const px = matrix[o + 12] + view.instanceAnchor.x, pz = matrix[o + 14] + view.instanceAnchor.z;
        found.push({ x: px, z: pz, distance: Math.hypot(px - x, pz - z), scale: Math.hypot(matrix[o + 4], matrix[o + 5], matrix[o + 6]) });
      }
    });
    return found.sort((a, b) => a.distance - b.distance);
  };
  const facing = (item) => Math.atan2(-(item.x - x), -(item.z - z));
  const inView = (item) => Math.abs(Math.atan2(Math.sin(facing(item) - yaw), Math.cos(facing(item) - yaw))) < 0.9;
  const closeTo = (item, distance, extra) => {
    const back = facing(item);
    return { x: item.x + Math.sin(back) * distance, z: item.z + Math.cos(back) * distance, yaw: back, mode: 'fly', ...extra };
  };
  const trunks = collect(surface.treeView, 'stylized-pine-near', (g) => g.getAttribute('instanceMorphology') && !g.getAttribute('instanceLeafTint'))
    .filter((item) => item.distance > 3 && item.distance < 30 && inView(item));
  const sizes = trunks.map(({ scale }) => scale).sort((a, b) => a - b);
  const trunk = trunks.find(({ scale }) => scale >= (sizes[sizes.length >> 1] ?? 0));
  const shrub = collect(surface.bushView, 'stylized-bush-near', () => true)
    .find((item) => item.distance > 2.5 && item.distance < 30 && inView(item) && trunks.every((t) => Math.hypot(t.x - item.x, t.z - item.z) > 4));
  if (!trunk || !shrub) throw new Error(`No close plants: ${trunks.length} trunks, shrub ${Boolean(shrub)}.`);
  return {
    trunk: closeTo(trunk, 2.8, { heightAboveGround: 1.5, pitch: 0.02, fov: 55 }),
    trunks: closeTo(trunk, 9, { heightAboveGround: 1.7, pitch: 0, fov: 60 }),
    understory: closeTo(shrub, 2.2, { heightAboveGround: 1.3, pitch: -0.42, fov: 55 }),
  };
}

/** The largest burg above ground whose centre lies on `tileId`, with a street to stand in. */
export function findTownStreet({ tileId, minBuildings = 30, candidates = 12 }) {
  const store = window.__editor.terrainView.worldStore, { generator, tileSize } = store;
  const field = generator.ensureSettlementField();
  const seen = {}, towns = [];
  for (const entry of field.entries) {
    const { cellX, cellZ, id } = entry.settlement;
    const tile = generator.sampleBiome(cellX, cellZ);
    seen[tile] = (seen[tile] ?? 0) + 1;
    if (tile !== tileId || towns.length >= candidates) continue;
    const { plan } = field.ensurePlan(entry);
    const street = plan.streets.find((item) => item.kind === 'main' && !item.avenue) ?? plan.streets[0];
    if (street?.points.length < 2 || plan.buildings.length < minBuildings) continue;
    towns.push({ id, cellX, cellZ, street, buildings: plan.buildings.length });
  }
  const town = towns.sort((a, b) => b.buildings - a.buildings)[0];
  if (!town) throw new Error(`No town of ${minBuildings} buildings on biome ${tileId}; burgs by biome: ${JSON.stringify(seen)}`);
  const [px, pz] = town.street.points[town.street.points.length >> 1];
  const [ex, ez] = town.street.points[0];
  return { burgId: Number(town.id), x: town.cellX * tileSize + px, z: -(town.cellZ * tileSize + pz), yaw: Math.atan2(-(ex - px), ez - pz) };
}

/** Of the houses facing the street point, the one nearest a wanted range, seen at its wall and at its roof. */
export function findHousePoses({ burgId, x, z }) {
  const view = window.__editor.terrainView.settlementView;
  const site = [...view.sites.values()].find((item) => Number(item.settlement.id) === burgId);
  const houses = (site?.placements ?? []).filter((item) => item.wealthTier && !item.small)
    .map((item) => ({ item, distance: Math.hypot(item.x - x, item.z - z) }))
    .filter(({ distance }) => distance > 7 && distance < 45).sort((a, b) => a.distance - b.distance);
  if (!houses.length) throw new Error(`No houses near the street of burg ${burgId}: ${[...new Set((site?.placements ?? []).map((p) => p.kind))].join(', ')}`);
  const { item: house, distance } = houses[0];
  const yaw = Math.atan2(-(house.x - x), -(house.z - z));
  const at = (from, extra) => ({ x: house.x + Math.sin(yaw) * from, z: house.z + Math.cos(yaw) * from, yaw, mode: 'fly', ...extra });
  return {
    wall: at(Math.min(distance, 9), { heightAboveGround: 1.7, pitch: 0.05, fov: 55 }),
    roof: at(Math.min(distance, 15), { heightAboveGround: 9, pitch: -0.2, fov: 50 }),
    street: { x, z, yaw, mode: 'fly', heightAboveGround: 1.7, pitch: 0.04, fov: 68 },
  };
}
