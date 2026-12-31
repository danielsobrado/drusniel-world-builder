import { recordCraftStats } from './CraftTelemetry.js';
import { PerfCounters } from '../../../../performance/qa/PerfCounters.js';
import { WAIT_FOR_DRAW_PREPARATION } from '../../../../../render/preparation/StagedDrawPublication.js';
import { craftBuilding } from './InteriorFinish.js';
import { worktopHeights } from './Worktops.js';
import { interiorCellJob } from './InteriorCellBake.js';
import { validateResponse } from './RoomReflection.js';
import { validateBounce } from './RoomBounce.js';
import { roomMood, validateMoods } from './RoomMood.js';
import { sunlightReturn, townGlow, validatePatchGlow } from './PatchGlow.js';
import { cellGap, interiorCells } from './InteriorCells.js';
import { cellBytes, evictCell, stageCell } from './InteriorCellStage.js';

function createWorker() {
  return new Worker(new URL('./InteriorCell.worker.js', import.meta.url), { type: 'module' });
}

/**
 * Standard rooms built by cell ahead of the distance they are drawn from, one
 * cell at a time. A site keeps its street doorways, surfaces and collision whole.
 */
export class InteriorCellStreamer {
  /**
   * @param {?{ bounce: object, moods: object, patchGlow?: object, sunReturn?: object, realm?: string }} lighting settings of the traced bounce
   *   (RoomBounce) and its moods (RoomMood), or null for the standard bake. `realm` shows every
   *   settlement in the mood of one realm.
   */
  constructor({ cells }, makeWorker = createWorker, lighting = null) {
    const { size, load, leave, lookSeconds, timeoutMs } = cells;
    if (![size, load, leave, lookSeconds, timeoutMs].every(n => Number.isFinite(n) && n > 0) || !(load < leave)) {
      throw new Error('Invalid interior cell settings');
    }
    if (lighting) {
      validateBounce(lighting.bounce);
      if (lighting.response) validateResponse(lighting.response);
      validateMoods(lighting.moods);
      if (lighting.patchGlow) validatePatchGlow(lighting.patchGlow);
    }
    this.sunReturn = lighting?.sunReturn ? sunlightReturn(lighting.sunReturn) : null;
    this.settings = cells;
    this.lighting = lighting;
    this.makeWorker = makeWorker;
    this.token = 0;
    this.active = null;
    /** Cells inside the draw range that are not published yet. */
    this.needed = 0;
    this.pending = false;
    this.residentBytes = 0;
  }

  attach(site) {
    site.interiorCells = interiorCells(site.plan.buildings, this.settings.size);
    const enchanted = this.lighting?.patchGlow ? townGlow(this.lighting.patchGlow, this.areaOf(site)) : null;
    site.interiorResponse = this.budget ? { ...this.lighting.response, shaft: this.budget.shaft, environment: this.budget.environment } : this.lighting?.response;
    site.interiorGlow = enchanted ?? this.sunReturn;
  }

  /** The lore realm a town's rooms are lit for, or null. */
  areaOf(site) {
    const { hasRegionalIdentity, identity } = site.plan.profile ?? {};
    return this.lighting.realm ?? (hasRegionalIdentity ? identity?.loreRealm : null) ?? null;
  }

  /** What a worker needs to light these buildings: plain data, with one mood for each. */
  lightingOf(site, buildings) {
    if (!this.lighting) return null;
    const { bounce, moods } = this.lighting;
    const area = this.areaOf(site);
    return { bounce, moods: buildings.map(({ kind }) => roomMood(moods, area, kind)) };
  }

  /** The site is going away and disposes what it has attached. */
  release(site) {
    if (this.active?.site === site) this.cancel();
    for (const cell of site.interiorCells) if (cell.meshes) this.account(-cellBytes(cell));
  }

  cancel() {
    const { active } = this;
    this.active = null;
    active?.job?.return();
  }

  stopWorker() {
    this.worker?.terminate();
    this.worker = null;
    this.props = undefined;
  }

  reset() {
    this.refinement?.reset();
    this.cancel();
    this.stopWorker();
    this.mainThread = false;
    this.needed = 0;
    this.pending = false;
  }

  account(bytes) {
    this.residentBytes += bytes;
    PerfCounters.set('interiorCellResidentBytes', this.residentBytes);
  }

  receive({ token, baked, error, ms, craft }) {
    const { active } = this;
    if (!active || active.job || active.token !== token) return;
    if (!baked) {
      this.fallBack(error);
      return;
    }
    recordCraftStats('interiorCell', craft);
    PerfCounters.inc('interiorCellBakeMs', ms);
    active.job = stageCell(active.site, active.cell, baked, active.preparation);
  }

  /**
   * The standard recipe in frame slices, so a broken worker never leaves an open door
   * on an empty shell. A traced bounce would overrun the slices and is left out.
   */
  fallBack(error) {
    console.warn('Building interior cells on the main thread.', error);
    PerfCounters.inc('interiorCellFallbacks');
    this.stopWorker();
    this.mainThread = true;
    if (this.active && !this.active.job) this.active.job = this.mainThreadJob(this.active);
  }

  *mainThreadJob({ site, cell, preparation }) {
    const baked = yield* interiorCellJob(cell.buildings.map(b => craftBuilding(site, b)), site.props, this.settings.size, null, Boolean(this.refinement), worktopHeights(this.refinement?.settings));
    yield* stageCell(site, cell, baked, preparation);
  }

  start(site, cell, preparation, now) {
    const active = this.active = { site, cell, preparation, token: ++this.token, started: now, job: null };
    if (this.mainThread) {
      active.job = this.mainThreadJob(active);
      return;
    }
    try {
      if (!this.worker) {
        const worker = this.worker = this.makeWorker();
        worker.onmessage = event => { if (worker === this.worker) this.receive(event.data); };
        worker.onerror = worker.onmessageerror = event => {
          if (worker === this.worker) this.fallBack(event.message ?? 'Interior cell worker failed');
        };
      }
      const message = { token: active.token, buildings: cell.buildings.map(b => craftBuilding(site, b)), cellMetres: this.settings.size,
        refine: Boolean(this.refinement), worktops: worktopHeights(this.refinement?.settings),
        lighting: this.refinement ? null : this.lightingOf(site, cell.buildings) };
      // Clone only the scan geometry once. Textures and GPU resources stay site-owned.
      if (this.props !== site.props) {
        this.props = site.props;
        message.props = site.props ? { props: site.props.props } : null;
      }
      this.worker.postMessage(message);
      PerfCounters.inc('interiorCellRequests');
    } catch (error) {
      this.fallBack(error);
    }
  }

  /** Retire what was left behind and return the nearest cell still to build. */
  plan(view, focus, draw, pressure) {
    const constrained = Boolean(pressure?.overSoftMemory || pressure?.rendererPressure?.active);
    const reach = draw.range + draw.hysteresis;
    const load = constrained ? draw.range : Math.max(draw.range, this.settings.load);
    const leave = constrained ? reach : Math.max(reach, this.settings.leave);
    const { vx, vz } = view.predictor;
    const ahead = constrained ? 0 : this.settings.lookSeconds;
    let next = null;
    this.needed = 0;
    for (const site of view.sites.values()) {
      if (!site.pavingReady || !site.interiorCells) continue;
      const x = focus.x - site.centre.x, z = focus.z - site.centre.z;
      for (const cell of site.interiorCells) {
        const near = cellGap(cell, x, z);
        const gap = Math.min(near, cellGap(cell, x + vx * ahead, z + vz * ahead));
        if (gap > leave) {
          if (cell.meshes) {
            this.account(-cellBytes(cell));
            evictCell(site, cell);
            PerfCounters.inc('interiorCellEvictions');
          } else if (this.active?.cell === cell) this.cancel();
          continue;
        }
        if (cell.meshes || cell.failed) continue;
        const required = near < draw.range;
        if (required) this.needed += 1;
        if (gap < load && (required || !pressure?.pauseSpeculativeWorkers) && (!next || near < next.near)) next = { site, cell, near };
      }
    }
    return next;
  }

  /** @param {{ range: number, hysteresis: number }} draw the distances rooms are drawn within */
  update(view, focus, now, draw, shouldYield) {
    const { drawPreparation: preparation, worldPartition } = view.terrainView;
    const next = this.plan(view, focus, draw, worldPartition?.lastBudgetStatus);
    if (next && this.active && !this.active.job && next.near < draw.range) {
      const current = this.active;
      const gap = cellGap(current.cell, focus.x - current.site.centre.x, focus.z - current.site.centre.z);
      if (gap >= draw.range) {
        this.cancel();
        this.stopWorker();
      }
    }
    if (!this.active && next) this.start(next.site, next.cell, preparation, now);
    const { active } = this;
    if (active && !active.job && now - active.started > this.settings.timeoutMs) this.fallBack('Interior cell timed out');
    if (active?.job) this.advance(active, shouldYield);
    this.pending = Boolean(this.active || this.needed);
  }

  advance(active, shouldYield) {
    try {
      while (!shouldYield()) {
        const step = active.job.next();
        if (step.done) {
          this.active = null;
          this.account(cellBytes(active.cell));
          PerfCounters.inc('interiorCellsPublished');
          return;
        }
        if (step.value === WAIT_FOR_DRAW_PREPARATION) return;
      }
    } catch (error) {
      this.active = null;
      active.cell.failed = true;
      console.error(`Settlement ${active.site.id} could not build its rooms in cell ${active.cell.key}.`, error);
    }
  }
}
