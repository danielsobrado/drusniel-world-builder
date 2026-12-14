/** Diagnostic ceiling only: compatible material/geometry identity within a main-camera target. */
export function summarizeTerrainBatchCandidates(draws) {
  const targets = new Map();
  let totalDraws = 0;
  let ungroupableDraws = 0;
  for (const { object, material, target } of draws) {
    totalDraws++;
    const geometry = object.geometry;
    const index = geometry?.index;
    const position = geometry?.attributes?.position;
    if (!material || !index || !position || geometry.groups?.length || geometry.indirect) {
      ungroupableDraws++;
      continue;
    }
    let groups = targets.get(target);
    if (!groups) targets.set(target, groups = []);
    let group = groups.find(candidate => candidate.material === material
      && candidate.index === index && candidate.position === position
      && candidate.start === geometry.drawRange?.start && candidate.count === geometry.drawRange?.count
      && candidate.receiveShadow === object.receiveShadow && candidate.renderOrder === object.renderOrder
      && candidate.layers === object.layers?.mask
      && Object.keys(candidate.attributes).length === Object.keys(geometry.attributes).length
      && Object.keys(candidate.attributes).every(name => candidate.attributes[name] === geometry.attributes[name]));
    if (!group) {
      group = { material, index, position, attributes: geometry.attributes,
        start: geometry.drawRange?.start, count: geometry.drawRange?.count,
        receiveShadow: object.receiveShadow, renderOrder: object.renderOrder,
        layers: object.layers?.mask, slots: new Set(), draws: 0 };
      groups.push(group);
    }
    group.slots.add(object);
    group.draws++;
  }
  const groups = [];
  let minimumDraws = ungroupableDraws;
  for (const [target, batches] of targets) for (const group of batches) {
    // Repeated submissions may be distinct nested passes. Do not count those as savings.
    minimumDraws += 1 + group.draws - group.slots.size;
    groups.push({
      target: target?.texture?.name || target?.name || (target ? 'offscreen' : 'canvas'),
      material: group.material.name || group.material.type || 'unnamed',
      regionalFeatures: group.material.userData?.regionalTerrainFeatures ?? null,
      uniqueSlots: group.slots.size, draws: group.draws,
    });
  }
  return { totalDraws, minimumDraws, maximumPossibleDrawReduction: totalDraws - minimumDraws,
    ungroupableDraws, groups };
}
