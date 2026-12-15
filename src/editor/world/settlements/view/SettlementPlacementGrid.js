/**
 * Spatial cell index for a settlement's placements.
 *
 * Groups placements into ground-plane cells so classification passes visit
 * cells near the camera first (bringing the near ring up within a few frames)
 * and can skip distant settled cells on small movement steps.
 */
export const SETTLEMENT_CELL_METRES = 48;

export class SettlementPlacementGrid {
  /**
   * @param {Array<{ x: number, z: number }>} placements
   * @param {number} [cellSize]
   */
  constructor(placements, cellSize = SETTLEMENT_CELL_METRES) {
    this.placements = placements;
    this.cellSize = cellSize;
    this.cells = buildCells(placements, cellSize);
    // Reusable scratch order array sorted in-place so classification passes allocate nothing.
    this.ordered = [...this.cells];
  }

  /**
   * Cells sorted in-place nearest-first from `(focusX, focusZ)` with `cell.distSq` updated.
   */
  orderedCells(focusX, focusZ) {
    const ordered = this.ordered;
    for (let i = 0; i < ordered.length; i += 1) {
      const cell = ordered[i];
      const dx = cell.centreX - focusX;
      const dz = cell.centreZ - focusZ;
      cell.distSq = dx * dx + dz * dz;
    }
    ordered.sort((a, b) => a.distSq - b.distSq);
    return ordered;
  }
}

function buildCells(placements, cellSize) {
  const byKey = new Map();
  for (let index = 0; index < placements.length; index += 1) {
    const placement = placements[index];
    if (placement.standalone) continue;
    const cx = Math.floor(placement.x / cellSize);
    const cz = Math.floor(placement.z / cellSize);
    const key = `${cx},${cz}`;
    let cell = byKey.get(key);
    if (!cell) {
      cell = {
        cx,
        cz,
        centreX: (cx + 0.5) * cellSize,
        centreZ: (cz + 0.5) * cellSize,
        indices: [],
        distSq: 0,
        hasTimedFade: false,
      };
      byKey.set(key, cell);
    }
    cell.indices.push(index);
  }
  const cells = [...byKey.values()];
  for (const cell of cells) cell.indices = Uint32Array.from(cell.indices);
  return cells;
}

/** Lazily builds and caches the spatial grid for `site.placements`. */
export function placementGridFor(site) {
  const placements = site?.placements;
  if (!placements?.length) return null;
  if (site.placementGrid?.placements !== placements) {
    site.placementGrid = new SettlementPlacementGrid(placements);
  }
  return site.placementGrid;
}
