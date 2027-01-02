import { settlementBandEmptied } from '../../editor/world/settlements/view/SettlementSelection.js';
import { directAttributeSubmission, drawSubmissionEvidence } from './DrawSubmissionEvidence.js';

function aggregate(values) {
  if (values.includes(false)) return false;
  return values.length > 0 && values.every(value => value === true) ? true : null;
}

export function visibleSettlementDraws(root) {
  const meshes = [];
  function visit(node) {
    if (!node?.visible) return;
    if (node.isMesh && (!node.isInstancedMesh || node.count > 0)
        && !(node.geometry?.isInstancedBufferGeometry && node.geometry.instanceCount === 0)) meshes.push(node);
    for (const child of node.children ?? []) visit(child);
  }
  visit(root);
  return meshes;
}

/** Inspect the same active prototype tier used by the skyline handoff. */
export function settlementCoverageDraws(view, coverage) {
  const meshes = new Set();
  let missing = 0;
  for (const [key, bands] of coverage?.required ?? []) {
    const entry = view.pool?.get(key);
    for (const band of bands) {
      if (settlementBandEmptied(view, key, band)) continue;
      const tier = entry?.[band];
      const active = tier?.publication?.previous ?? tier;
      if (!active?.meshes?.length || active.publication) { missing++; continue; }
      for (const mesh of active.meshes) {
        if (mesh.parent !== view.root || !mesh.visible || !(mesh.count > 0)) missing++;
        else meshes.add(mesh);
      }
    }
  }
  return { meshes: [...meshes], missing };
}

/** Direct static geometry and instance submissions are independent of pipeline preparation. */
export function settlementDrawEvidence(terrain, meshes, missingGroups = 0) {
  const draws = [...new Set(meshes)];
  const submission = drawSubmissionEvidence(terrain, draws);
  const attributes = new Set();
  for (const mesh of draws) {
    for (const attribute of Object.values(mesh.geometry?.attributes ?? {})) {
      if (!attribute.isInstancedBufferAttribute && !attribute.isStorageBufferAttribute
          && !attribute.isStorageInstancedBufferAttribute) attributes.add(attribute);
    }
    if (mesh.geometry?.index) attributes.add(mesh.geometry.index);
  }
  return { ...submission, missingGroups,
    geometryBuffersSubmitted: aggregate([...attributes].map(attribute => directAttributeSubmission(terrain?.renderer, attribute))) };
}
