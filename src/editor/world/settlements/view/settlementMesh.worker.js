import { isStoneKind } from '../SettlementStones.js';
import { buildSettlementMeshData } from './SettlementMeshData.js';
import { buildStoneMeshData } from './SettlementStoneMesh.js';

self.onmessage = ({ data: { id, style, kind, variant, architecture } }) => {
  try {
    const { data, transfer } = isStoneKind(kind) ? buildStoneMeshData(style, kind, variant)
      : buildSettlementMeshData(style, kind, variant, architecture);
    self.postMessage({ id, data }, transfer);
  } catch (error) {
    self.postMessage({ id, error: error instanceof Error ? error.message : String(error) });
  }
};
