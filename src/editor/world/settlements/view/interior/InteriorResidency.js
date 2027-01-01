import { worktopHeights } from './Worktops.js';
import { recordCraftStats } from './CraftTelemetry.js';
import { PerfCounters } from '../../../../performance/qa/PerfCounters.js';
import { WAIT_FOR_DRAW_PREPARATION } from '../../../../../render/preparation/StagedDrawPublication.js';
import { craftBuilding, interiorContext, interiorFinish, validateFinish } from './InteriorFinish.js';
import { InteriorRoomIndex } from './InteriorRoomIndex.js';
import { lightPatch } from './InteriorLightRanges.js';
import { selectPortal } from './InteriorPortal.js';
import { InteriorHandoff } from './InteriorHandoff.js';
import { releaseFrame, showExchange, stageFrame } from './InteriorFrameStage.js';

function createWorker() {
  return new Worker(new URL('./InteriorFrame.worker.js', import.meta.url), { type: 'module' });
}

/** One optional frame across the view. A site always owns its complete standard room. */
export class InteriorResidency {
  constructor(settings, makeWorker = createWorker) {
    validateFinish(settings.finish);
    const r = settings.residency;
    if (![r.enter, r.leave, r.immediate, r.switchMargin, r.lookSeconds, r.maxLead, r.timeoutMs, r.retryMs, r.maxBytes]
      .every(n => Number.isFinite(n) && n > 0) || !(r.immediate < r.enter && r.enter < r.leave)
      || !(r.facingCos >= 0 && r.facingCos <= 1) || !(Number.isInteger(r.retries) && r.retries >= 0)) throw new Error('Invalid interior residency settings');
    this.settings = settings;
    this.handoff = new InteriorHandoff(settings.handoff);
    this.makeWorker = makeWorker;
    this.token = 0;
    /** Rooms whose frame timed out, and when each may be tried again. */
    this.retryAt = new Map();
    /** A selected room still needs frame budget. */
    this.pending = false;
  }

  setEmitters(hearth, candles) {
    if (![hearth, candles].every(gain => Number.isFinite(gain) && gain >= 0 && gain <= 1)) {
      throw new RangeError('Expected hearth and candle levels in [0, 1]');
    }
    this.hearth = hearth;
    this.candles = candles;
    if (this.state?.patch) this.state.light?.setEmitters(hearth, candles);
  }

  index(site, generator, tileSize) {
    const index = new InteriorRoomIndex();
    index.context = interiorContext({ generator, tileSize, settlement: site.settlement, plan: site.plan });
    return index;
  }

  release(site) {
    const state = this.state;
    if (!state || (site && state.room.site !== site)) return;
    this.state = null;
    this.air?.clear();
    this.atlas?.clear();
    releaseFrame(state);
    if (state.waiting) this.stopWorker();
    if (state.patch) PerfCounters.inc('interiorFrameIndexBytes', state.patch.bytes);
    PerfCounters.set('interiorFrameResidentBytes', 0);
  }

  /** The standard batches behind these rooms are about to go. */
  releaseRooms(rooms) {
    if (rooms.has(this.state?.room)) this.release();
  }

  stopWorker() {
    this.worker?.terminate();
    this.worker = null;
    this.props = undefined;
    this.cacheBytes = 0;
  }

  reset() {
    this.release();
    this.air?.reset();
    this.stopWorker();
    this.pending = false;
  }

  fail(state, error) {
    if (this.state !== state) return;
    state.room.failed = true;
    PerfCounters.inc('interiorFrameFallbacks');
    console.warn('Keeping the standard interior in settlement', state.room.site.id, error);
    this.release();
  }

  /** A late frame says the machine was busy, not that the room cannot have one: try again later, a few times. */
  timeOut(state, now) {
    const { room } = state, { retries, retryMs } = this.settings.residency;
    this.fail(state, 'Frame preparation timed out');
    room.timeouts = (room.timeouts ?? 0) + 1;
    if (room.timeouts <= retries) this.retryAt.set(room, now + retryMs * room.timeouts);
  }

  allowRetries(now) {
    for (const [room, at] of this.retryAt) {
      if (now < at) continue;
      room.failed = false;
      this.retryAt.delete(room);
    }
  }

  receive(data) {
    const state = this.state;
    if (!state?.waiting || state.token !== data.token) return;
    state.waiting = false;
    state.cacheHit = data.cacheHit ?? false;
    state.diskHit = data.diskHit ?? false;
    this.cacheBytes = data.cacheBytes ?? 0;
    if (!data.groups) {
      this.fail(state, data.error ?? 'No suitable frame for this room');
      return;
    }
    recordCraftStats('interiorFrame', data.craft);
    PerfCounters.inc('interiorFrameBakeMs', data.ms);
    state.job = this.stage(state, data);
  }

  *stage(state, data) {
    state.atlas = this.atlas;
    let budget = this.profile?.updateBytes ?? this.settings.residency.maxBytes;
    if (state.room.site.lightingFor || state.room.site.cellStreamer?.refinement) {
      state.light = lightPatch(state.room, data.channels, this.settings.lightOnly, budget, this.atlas);
      budget -= state.light.bytes;
    }
    if (this.settings.lightOnly) {
      state.patch = { bytes: 0, restore() {} };
      return;
    }
    yield* stageFrame(state, data.groups, budget, this.handoff);
  }

  start(state) {
    const { building, site } = state.room;
    const message = { token: state.token, building: craftBuilding(site, building), limits: this.settings.finish, lighting: site.lightingFor?.(building) ?? site.cellStreamer?.lightingOf(site, [building]) ?? null,
      refine: Boolean(site.lightingFor || site.cellStreamer?.refinement), lightOnly: Boolean(this.settings.lightOnly),
      recipe: this.settings.lightOnly ? { worktops: worktopHeights(this.settings) } : interiorFinish(building, site.roomIndex.context, this.settings) };
    if (!this.worker) {
      const worker = this.worker = this.makeWorker();
      worker.onmessage = event => this.receive(event.data);
      worker.onerror = worker.onmessageerror = event => {
        if (worker !== this.worker) return;
        this.stopWorker();
        if (this.state?.waiting) this.fail(this.state, event.message ?? 'Frame worker failed');
      };
    }
    // Clone only the scan geometry once. Textures and GPU resources stay site-owned.
    if (this.props !== site.props) {
      this.props = site.props;
      message.props = site.props ? { props: site.props.props } : null;
    }
    this.worker.postMessage(message);
    PerfCounters.inc('interiorFrameRequests');
  }

  update(view, focus, camera, now, shouldYield) {
    const room = this.advance(view, focus, camera, now, shouldYield);
    this.atlas?.transport?.update(view.terrainView.renderer, camera, this.atlas.weight.value);
    this.air?.update(this.state, view.terrainView.renderer, camera, now);
    this.pending = Boolean(room && !room.failed && !this.state?.patch);
  }

  /** Dissolve in while the room stays selected and out once it is not, then give the standard room back. */
  exchange(state, wanted, now) {
    if (wanted && this.handoff.settled) return;
    const done = this.handoff.advance(wanted ? 1 : 0, now);
    state.light?.apply(this.handoff.coverage.value);
    if (done && !wanted) this.release();
    else showExchange(state, !done);
  }

  /** Returns the selected room, or nothing where detail is unavailable. */
  advance(view, focus, camera, now, shouldYield) {
    const { drawPreparation: preparation, worldPartition } = view.terrainView;
    const pressure = worldPartition?.lastBudgetStatus;
    if (!preparation?.settings.enabled || preparation.disposed || preparation.renderer?._isDeviceLost
      || pressure?.overSoftMemory || pressure?.rendererPressure?.active) {
      this.reset();
      return null;
    }
    this.allowRetries(now);
    const rules = this.settings.residency;
    const device = preparation.renderer?.backend?.device;
    const room = selectPortal(view.sites.values(), focus, camera, view.predictor, this.state?.room, rules);
    let state = this.state;
    if (state && (state.preparation !== preparation || state.device !== device || (state.room !== room && !state.patch))) {
      this.release();
      state = null;
    }
    if (state?.patch) {
      this.exchange(state, state.room === room, now);
      return room;
    }
    if (!room) return room;
    if (state && now - state.started > rules.timeoutMs) {
      this.timeOut(state, now);
      return room;
    }
    if (!state && pressure?.pauseSpeculativeWorkers) return null;
    if (state?.waiting || shouldYield()) return room;
    try {
      if (!state) {
        this.state = state = { room, token: ++this.token, preparation, device, started: now,
          waiting: true, meshes: [], exchange: [], bytes: 0, standardBytes: 0 };
        this.start(state);
        return room;
      }
      do {
        const step = state.job.next();
        if (step.done) {
          state.job = null;
          room.timeouts = 0;
          state.light?.setEmitters(this.hearth ?? 1, this.candles ?? 1);
          this.atlas?.publish();
          this.handoff.begin(now);
          PerfCounters.inc('interiorFramePublished');
          PerfCounters.inc('interiorFrameIndexBytes', state.patch.bytes);
          PerfCounters.set('interiorFrameResidentBytes', state.bytes + state.standardBytes + state.patch.bytes + (state.light?.bytes ?? 0));
          return room;
        }
        if (step.value === WAIT_FOR_DRAW_PREPARATION) return room;
      } while (!shouldYield());
    } catch (error) {
      this.fail(state, error);
    }
    return room;
  }
}
