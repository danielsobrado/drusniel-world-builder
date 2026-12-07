/**
 * CellManifest & stable cross-cell entity references.
 *
 * Enforces the separation between:
 *  - Authoritative WorldState (settlements, characters, factions, quests, mutations, voxel stamps)
 *  - CellPresentation (render handles owned per WorldCell)
 *
 * Cross-cell references always use stable canonical IDs rather than live JS object pointers:
 *   settlement:<id>
 *   object:<id>
 *   npc:<id>
 *   worldcell:<cx>:<cz>
 */

import { partitionCellKey } from './CellRecord.js';

export const ENTITY_REF_PREFIX = Object.freeze({
  SETTLEMENT: 'settlement',
  OBJECT: 'object',
  NPC: 'npc',
  WORLDCELL: 'worldcell',
});

export function createEntityRef(kind, id) {
  if (!kind || id === undefined || id === null || id === '') {
    throw new Error(`Invalid entity ref: kind=${kind}, id=${id}`);
  }
  return `${kind}:${id}`;
}

export function createWorldCellRef(cx, cz) {
  return `${ENTITY_REF_PREFIX.WORLDCELL}:${partitionCellKey(cx, cz)}`;
}

export function parseEntityRef(ref) {
  if (typeof ref !== 'string') throw new Error('Entity ref must be a string.');
  const idx = ref.indexOf(':');
  if (idx <= 0 || idx === ref.length - 1) throw new Error(`Malformed entity ref: ${ref}`);
  return { kind: ref.slice(0, idx), id: ref.slice(idx + 1) };
}

/**
 * Lightweight manifest describing what presentation fragments and content layers
 * belong to a WorldCell, without duplicating authoritative simulation entities.
 */
export class CellManifest {
  constructor(cx, cz, {
    contentLayers = null,
    settlementFragments = null,
    objectRefs = null,
    npcRefs = null,
    materialKeys = null,
  } = {}) {
    this.cx = cx;
    this.cz = cz;
    this.cellKey = partitionCellKey(cx, cz);
    this.cellRef = createWorldCellRef(cx, cz);
    this.contentLayers = new Set(contentLayers ?? ['base']);
    // Canonical settlement IDs whose presentation intersects this cell
    this.settlementRefs = new Set(settlementFragments ?? []);
    this.objectRefs = new Set(objectRefs ?? []);
    this.npcRefs = new Set(npcRefs ?? []);
    // Required material/shader keys for targeted pre-activation warmup
    this.materialKeys = new Set(materialKeys ?? []);
  }

  addSettlementFragment(settlementId) {
    this.settlementRefs.add(
      String(settlementId).startsWith('settlement:')
        ? String(settlementId)
        : createEntityRef(ENTITY_REF_PREFIX.SETTLEMENT, settlementId),
    );
  }

  addObjectRef(objectId) {
    this.objectRefs.add(
      String(objectId).startsWith('object:')
        ? String(objectId)
        : createEntityRef(ENTITY_REF_PREFIX.OBJECT, objectId),
    );
  }

  addNpcRef(npcId) {
    this.npcRefs.add(
      String(npcId).startsWith('npc:')
        ? String(npcId)
        : createEntityRef(ENTITY_REF_PREFIX.NPC, npcId),
    );
  }

  hasAnyActiveLayer(activeLayers) {
    if (!activeLayers || activeLayers.size === 0) return true;
    for (const layer of this.contentLayers) {
      if (activeLayers.has(layer)) return true;
    }
    return false;
  }
}

/**
 * Authoritative non-resident settlement & entity registry index.
 * Maps canonical settlement/entity IDs to the set of WorldCell keys they span,
 * ensuring a settlement crossing 4 cells has ONE authoritative record and 4 optional
 * presentation fragments.
 */
export class AuthoritativeEntityIndex {
  constructor() {
    this.settlementsById = new Map();
    this.settlementCells = new Map(); // canonical settlementId -> Set<cellKey>
    this.cellsToSettlements = new Map(); // cellKey -> Set<settlementId>
  }

  registerSettlement(settlementId, authoritativeState, cellKeys = []) {
    const id = String(settlementId);
    this.settlementsById.set(id, authoritativeState);
    this.setSettlementCells(id, cellKeys);
    return createEntityRef(ENTITY_REF_PREFIX.SETTLEMENT, id);
  }

  setSettlementCells(settlementId, cellKeys) {
    const id = String(settlementId);
    const prev = this.settlementCells.get(id);
    if (prev) {
      for (const key of prev) {
        const set = this.cellsToSettlements.get(key);
        if (set) {
          set.delete(id);
          if (set.size === 0) this.cellsToSettlements.delete(key);
        }
      }
    }
    const next = new Set(cellKeys);
    this.settlementCells.set(id, next);
    for (const key of next) {
      let set = this.cellsToSettlements.get(key);
      if (!set) {
        set = new Set();
        this.cellsToSettlements.set(key, set);
      }
      set.add(id);
    }
  }

  getSettlement(settlementId) {
    return this.settlementsById.get(String(settlementId)) ?? null;
  }

  getSettlementsInCell(cellKey) {
    const set = this.cellsToSettlements.get(cellKey);
    return set ? [...set] : [];
  }

  getCellsForSettlement(settlementId) {
    const set = this.settlementCells.get(String(settlementId));
    return set ? [...set] : [];
  }

  clear() {
    this.settlementsById.clear();
    this.settlementCells.clear();
    this.cellsToSettlements.clear();
  }
}
