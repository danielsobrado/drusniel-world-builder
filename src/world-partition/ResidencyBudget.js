/**
 * Residency accounting, memory pressure thresholds, and backpressure rules.
 *
 * Enforces:
 *  - CPU_READY queue > highWaterMark -> pause speculative worker dispatches
 *  - GPU_READY commit backlog > highWaterMark -> pause low-priority CPU generation
 *  - memory > softLimit -> cancel BACKGROUND and PREDICTED work
 *  - memory > hardLimit -> evict RETAINED cells before requesting more
 */

import { CELL_STATE } from './CellRecord.js';
import { PRIORITY_TIER } from './CellPriority.js';

const MIB = 1024 * 1024;

export const DEFAULT_RESIDENCY_BUDGET = Object.freeze({
  maxActiveCells: 49,
  maxCpuReadyCells: 81,
  retentionMs: 2500,
  softCpuMiB: 384,
  hardCpuMiB: 512,
  softGpuMiB: 256,
  hardGpuMiB: 384,
  cpuReadyHighWaterMark: 16,
  gpuCommitHighWaterMark: 12,
});

export class ResidencyBudget {
  constructor(config = {}) {
    this.config = { ...DEFAULT_RESIDENCY_BUDGET, ...config };
  }

  get softCpuBytes() {
    return this.config.softCpuMiB * MIB;
  }

  get hardCpuBytes() {
    return this.config.hardCpuMiB * MIB;
  }

  get softGpuBytes() {
    return this.config.softGpuMiB * MIB;
  }

  get hardGpuBytes() {
    return this.config.hardGpuMiB * MIB;
  }

  /**
   * Snapshot current residency usage and backpressure flags across all tracked cells.
   */
  evaluate({ cells, pendingGpuCommits = 0, resourceCacheBytes = 0 } = {}) {
    let activeCells = 0;
    let retainedCells = 0;
    let generatingCells = 0;
    let cpuReadyCells = 0;
    let gpuReadyCells = 0;
    let failedCells = 0;
    let cpuBytes = resourceCacheBytes;
    let gpuBytes = 0;

    for (const cell of cells.values()) {
      cpuBytes += cell.cpuBytes;
      gpuBytes += cell.gpuBytes;
      switch (cell.state) {
        case CELL_STATE.ACTIVE:
          activeCells += 1;
          break;
        case CELL_STATE.RETAINED:
          retainedCells += 1;
          break;
        case CELL_STATE.REQUESTED:
        case CELL_STATE.GENERATING_LOADING:
          generatingCells += 1;
          break;
        case CELL_STATE.CPU_READY:
          cpuReadyCells += 1;
          break;
        case CELL_STATE.GPU_READY:
          gpuReadyCells += 1;
          break;
        case CELL_STATE.FAILED:
          failedCells += 1;
          break;
        default:
          break;
      }
    }

    const overSoftMemory = cpuBytes > this.softCpuBytes || gpuBytes > this.softGpuBytes;
    const overHardMemory = cpuBytes > this.hardCpuBytes || gpuBytes > this.hardGpuBytes;
    const cpuReadyBackpressure = cpuReadyCells >= this.config.cpuReadyHighWaterMark;
    const gpuCommitBackpressure = (gpuReadyCells + pendingGpuCommits) >= this.config.gpuCommitHighWaterMark;
    const overCpuCellCap = (activeCells + retainedCells + cpuReadyCells + gpuReadyCells) >= this.config.maxCpuReadyCells;

    return {
      activeCells,
      retainedCells,
      generatingCells,
      cpuReadyCells,
      gpuReadyCells,
      failedCells,
      cpuBytes,
      gpuBytes,
      overSoftMemory,
      overHardMemory,
      cpuReadyBackpressure,
      gpuCommitBackpressure,
      overCpuCellCap,
      pauseSpeculativeWorkers: cpuReadyBackpressure || gpuCommitBackpressure || overSoftMemory || overCpuCellCap,
      cancelSpeculativeWork: overSoftMemory,
      mustEvictRetained: overHardMemory || overCpuCellCap || (activeCells + retainedCells) > this.config.maxActiveCells,
    };
  }

  /**
   * Determine whether a cell request of `tier` is allowed to dispatch under current backpressure.
   * CRITICAL and NEAR tiers are always permitted so speculative backpressure cannot starve gameplay.
   */
  canDispatchTier(tier, status) {
    if (tier <= PRIORITY_TIER.NEAR) return true;
    if (status.pauseSpeculativeWorkers) return false;
    return true;
  }
}
