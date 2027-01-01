/** Camera poses in towns, found in the page from the town's own plan: pass these to `page.evaluate`. */

/** In the page: a burg's main street, `along` (0..1) of the way from the centre to its end, facing the centre. */
export function townStreetPose({ burgId, along = 0.35 }) {
  const store = window.__editor.terrainView.worldStore;
  const field = store.generator.ensureSettlementField();
  const entry = field.entries.find(item => Number(item.settlement.id) === burgId);
  if (!entry) throw new Error(`Burg ${burgId} is absent from the loaded world.`);
  const street = field.ensurePlan(entry).plan.streets.find(item => item.kind === 'main' && !item.avenue);
  if (!street?.points.length) throw new Error(`Burg ${burgId} has no main street.`);
  const [ex, ez] = [...street.points].sort((a, b) => Math.hypot(...b) - Math.hypot(...a))[0];
  const cx = entry.settlement.cellX * store.tileSize, cz = -entry.settlement.cellZ * store.tileSize;
  return { x: cx + ex * along, z: cz - ez * along, yaw: Math.atan2(ex, -ez) };
}

/** Loads the town and frames each room from its own door and walls. */
export async function townRoomPoses({ burgId, wanted }) {
  const qa = window.__worldVisualQa;
  await qa.loadStillmeadow(burgId);
  const [{ houseShell }, { reviewCamera, roomPoint }] = await Promise.all([
    import('/src/editor/world/settlements/view/SettlementInteriorGeometry.js'), import('/src/editor/performance/qa/tavern/TavernCameras.js')]);
  const { worldStore } = window.__editor.terrainView, field = worldStore.generator.ensureSettlementField();
  const entry = field.entries.find(item => Number(item.settlement.id) === burgId), { buildings } = field.ensurePlan(entry).plan;
  return { settlementId: entry.settlement.id, rooms: wanted.map(want => {
    const index = /^\d+$/.test(want) ? Number(want) : buildings.findIndex(b => b.kind === want && houseShell(b));
    const building = buildings[index], shell = building && houseShell(building);
    if (!shell) throw new Error(`No enterable ${want} in town ${burgId}`);
    const frame = { building, settlement: entry.settlement, tileSize: worldStore.tileSize };
    const { x0, x1, back, inner, front } = shell, x = building.door.x, mid = (back + inner) / 2;
    const pose = (feet, target) => reviewCamera(frame, { ...roomPoint(frame, feet), y: building.pad }, target, { eyeHeight: 1.7, fovDegrees: 68 });
    return { kind: building.kind, index, poses: {
      street: pose([x, front + 3.2], [x, 1.3, back]), threshold: pose([x, inner], [(x0 + x1) / 2, 1, back]),
      room: pose([x, inner - 1.1], [(x0 + x1 * 2) / 3, 0.9, back]), floor: pose([x, inner - 1.1], [(x0 * 2 + x1) / 3, 0.1, mid]),
      reverse: pose([x, mid], [x, 1.3, front]) } };
  }) };
}
