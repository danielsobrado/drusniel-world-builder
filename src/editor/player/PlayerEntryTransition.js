/**
 * Separates asking for player mode from letting the player move.
 *
 * Walk mode used to hand control over on the click and then watch the chunk
 * queue under a small card, closing it after twelve quiet frames or 20 s
 * whatever the world looked like. Here the player is held (`entryBlocked`) behind
 * a full-screen curtain while the real gameplay scene keeps rendering under it,
 * and released only once `readWorldReadiness` passes, every heading has been
 * drawn once, and frame times have settled. A timeout never counts as ready: it
 * offers retry, entering as-is (logged with what was still missing) or cancel.
 *
 * The timeout measures a stall, not a total: it fires after `timeoutMs` in which the
 * remaining work (`readiness.work`) never fell and no later stage was reached, so a
 * slower GPU that is still compiling is not failed for being slow. `maxWaitMs` caps
 * the whole wait, for work that rises and falls without ever finishing.
 */
export const ENTRY_STATES = Object.freeze({
  IDLE: 'IDLE',
  VALIDATING_SPAWN: 'VALIDATING_SPAWN',
  PREPARING_WORLD: 'PREPARING_WORLD',
  PREPARING_ASSETS: 'PREPARING_ASSETS',
  PREPARING_GPU: 'PREPARING_GPU',
  STABILIZING: 'STABILIZING',
  READY: 'READY',
  PLAYING: 'PLAYING',
  FAILED: 'FAILED',
});
const S = ENTRY_STATES;

const STEPS = Object.freeze([
  { id: S.VALIDATING_SPAWN, label: 'Checking the spawn point' },
  { id: S.PREPARING_WORLD, label: 'Terrain and collision' },
  { id: S.PREPARING_ASSETS, label: 'Forests, rocks and settlements' },
  { id: S.PREPARING_GPU, label: 'Shaders and GPU uploads' },
  { id: S.STABILIZING, label: 'Looking around' },
]);

export const DEFAULT_PLAYER_ENTRY = Object.freeze({
  enabled: true, settleFrames: 12, hitchFrameMs: 50, lookSweepSteps: 4,
  framesPerHeading: 3, stabilizeMaxMs: 8000, timeoutMs: 60000, maxWaitMs: 300000,
});
const STAGE_ORDER = [S.PREPARING_WORLD, S.PREPARING_ASSETS, S.PREPARING_GPU, S.STABILIZING];
const stageOf = (readiness) => (!readiness.stages.world ? S.PREPARING_WORLD
  : !readiness.stages.assets ? S.PREPARING_ASSETS
    : !readiness.stages.gpu ? S.PREPARING_GPU : S.STABILIZING);

export class PlayerEntryTransition {
  constructor({ playerController, loading, readReadiness, onFrame, onCancel, worldName = () => 'Drusniel World',
    settings = DEFAULT_PLAYER_ENTRY, now = () => performance.now(), log = console }) {
    Object.assign(this, { playerController, loading, readReadiness, onCancel, worldName, settings, now, log });
    this.state = S.IDLE;
    this.generation = 0;
    this.session = null;
    this.lastReadiness = null;
    this.stopFrames = onFrame(() => this.tick());
  }

  /** Starts (or restarts, superseding any running one) an entry. Returns false when nothing needed holding. */
  begin(reason = 'enter') {
    const player = this.playerController;
    // CameraCutCoordinator has already installed the new destination pose.
    this.#end({ restorePose: reason !== 'teleport' });
    this.generation += 1;
    if (!this.settings.enabled || player.harnessActive || player.groundOverride) return false;
    const readiness = this.#validSpawn() ? this.readReadiness() : null;
    this.lastReadiness = readiness;
    this.unstable = false;
    this.reason = reason;
    if (readiness?.ready && !readiness.errors.length) {
      // Already resident (walking back over visited ground): no curtain.
      this.state = S.PLAYING;
      return false;
    }
    Object.assign(this, { reason, startedAt: this.now(), lastFrameAt: null, peaks: {}, shown: {}, heading: 0,
      headingFrames: 0, settled: 0, stabilizeStartedAt: null, unstable: false, basePose: null });
    // The stage the entry starts in is not progress; only reaching a later one is.
    this.furthestStage = -1;
    this.#restartClock(this.startedAt, readiness ? stageOf(readiness) : null, readiness);
    player.entryBlocked = true;
    player.resetInput?.();
    this.session = this.loading.begin({
      title: this.worldName(), steps: STEPS, presentation: 'cinematic', instant: true,
      theme: { key: '', subtitle: reason === 'teleport' ? 'Travelling' : 'Entering the world' },
    });
    this.#actions([{ id: 'cancel', label: 'Cancel', run: () => this.cancel() }]);
    this.#go(S.VALIDATING_SPAWN);
    return true;
  }

  get active() {
    return ![S.IDLE, S.PLAYING].includes(this.state);
  }

  getState() {
    return { state: this.state, reason: this.reason ?? null, blockers: this.lastReadiness?.blockers ?? [],
      optional: this.lastReadiness?.optional ?? [], unstable: Boolean(this.unstable) };
  }

  cancel() {
    if (!this.active) return;
    this.#end();
    this.onCancel?.();
  }

  /** Leaving walk mode, or a location taking over, ends a pending entry without a scene. */
  abandon() {
    if (this.active) this.#end();
  }

  tick() {
    if (!this.active || this.state === S.FAILED) return;
    const player = this.playerController;
    if (player.groundOverride || player.harnessActive) { this.#release(); return; }
    const now = this.now();
    const frameMs = this.lastFrameAt === null ? 0 : now - this.lastFrameAt;
    this.lastFrameAt = now;
    if (this.state === S.VALIDATING_SPAWN) {
      if (!this.#validSpawn()) {
        this.#fail('The spawn point is outside the world.', false);
        return;
      }
      this.#go(S.PREPARING_WORLD);
      return;
    }
    const readiness = this.lastReadiness = this.readReadiness();
    if (readiness.errors.length) { this.#fail(readiness.errors[0], true); return; }
    // A later stage that regresses (a new streaming wave) sends the entry back.
    const stage = stageOf(readiness);
    // CameraCutCoordinator owns its own timeout while preparing the destination; start the entry clock once cut hands off.
    if (player.cutBlocked) this.#restartClock(now, stage, readiness);
    else this.#noteProgress(stage, readiness, now);
    this.lastStage = stage;
    const stalled = now - this.progressAt > this.settings.timeoutMs;
    if (stalled || now - this.startedAt > (this.settings.maxWaitMs ?? Infinity)) {
      this.#fail(`Timed out waiting for: ${readiness.blockers.join(', ') || 'frame stability'}.`, true);
      return;
    }
    if (stage !== S.STABILIZING) {
      if (this.state !== stage) this.#go(stage);
      this.settled = 0;
      this.#progress(stage, readiness);
      return;
    }
    if (player.cutBlocked) return;
    if (this.state !== S.STABILIZING) { this.#go(S.STABILIZING); this.stabilizeStartedAt = now; }
    this.#stabilize(frameMs, now);
  }

  dispose() {
    this.#end();
    this.stopFrames?.();
  }

  #validSpawn() {
    const position = this.playerController.getStatus().position;
    return Boolean(position && [position.x, position.y, position.z].every(Number.isFinite));
  }

  #stabilize(frameMs, now) {
    const { lookSweepSteps, framesPerHeading, settleFrames, hitchFrameMs, stabilizeMaxMs } = this.settings;
    const player = this.playerController;
    // Draw every heading once behind the curtain, so turning on release meets no
    // first-use pipeline, LOD swap or missing draw that only one direction needed.
    if (this.heading < lookSweepSteps) {
      this.basePose ??= { yaw: player.yaw, pitch: player.pitch };
      if (this.headingFrames === 0) {
        player.setPose({ yaw: this.basePose.yaw + (this.heading * 2 * Math.PI) / lookSweepSteps, pitch: 0 });
      }
      this.session.units(this.heading, lookSweepSteps + 1).detail(`Rendering view ${this.heading + 1} of ${lookSweepSteps}`);
      if (++this.headingFrames >= framesPerHeading) {
        this.heading += 1;
        this.headingFrames = 0;
        if (this.heading === lookSweepSteps) player.setPose(this.basePose);
      }
      return;
    }
    this.settled = frameMs <= hitchFrameMs ? this.settled + 1 : 0;
    this.session.units(lookSweepSteps, lookSweepSteps + 1).detail('Settling frame times');
    const overdue = now - this.stabilizeStartedAt > stabilizeMaxMs;
    if (this.settled < settleFrames && !overdue) return;
    if (overdue) {
      // Everything is resident and compiled; this machine just runs slower than the hitch line.
      this.unstable = true;
      this.log.warn?.(`Player entry: frame times did not settle under ${hitchFrameMs} ms within ${stabilizeMaxMs} ms; releasing.`);
    }
    this.#go(S.READY);
    this.#release();
  }

  /** Starts the clocks over from what is reached now: only later work counts as progress. */
  #restartClock(now, stage = null, readiness = null) {
    Object.assign(this, { startedAt: now, progressAt: now,
      lowestWork: Number.isFinite(readiness?.work) ? readiness.work : Infinity,
      furthestStage: Math.max(this.furthestStage ?? -1, STAGE_ORDER.indexOf(stage)) });
  }

  /** Progress is remaining work falling below its lowest so far, or a stage reached for the first time. */
  #noteProgress(stage, readiness, now) {
    this.progressAt ??= this.startedAt;
    const stageIndex = STAGE_ORDER.indexOf(stage);
    if (stageIndex > (this.furthestStage ?? -1)) { this.furthestStage = stageIndex; this.progressAt = now; }
    if (Number.isFinite(readiness.work) && readiness.work < (this.lowestWork ?? Infinity)) {
      this.lowestWork = readiness.work;
      this.progressAt = now;
    }
  }

  #progress(stage, readiness) {
    const pending = stage === S.PREPARING_WORLD ? readiness.terrain.loading + readiness.terrain.pendingCommits
      + Number(!readiness.collision) : (readiness.work ?? readiness.blockers.length);
    // Against the deepest backlog seen, never backwards within a step: a blocker that flickers,
    // or a new wave, holds the bar rather than pulling it back and forth.
    const peak = this.peaks[stage] = Math.max(this.peaks[stage] ?? 0, pending);
    const fraction = this.shown[stage] = Math.max(this.shown[stage] ?? 0, (peak - pending) / Math.max(1, peak));
    this.session.units(Math.round(fraction * Math.max(1, peak)), Math.max(1, peak));
    this.session.detail(readiness.blockers.slice(0, 4).join(' · '));
  }

  #go(state) {
    this.state = state;
    if (STEPS.some(step => step.id === state)) this.session?.start(state);
  }

  #actions(actions) {
    const session = this.session;
    session?.setActions?.(actions.map(action => ({ ...action, run: () => {
      if (this.session === session) action.run();
    } })));
  }

  #fail(message, recoverable) {
    this.state = S.FAILED;
    this.session.fail(message);
    this.log.warn?.(`Player entry failed (${this.reason}): ${message}`);
    this.#actions([
      ...(recoverable ? [{ id: 'retry', label: 'Keep waiting', run: () => this.#retry() }] : []),
      ...(recoverable ? [{ id: 'enter', label: 'Enter anyway', run: () => this.#enterAnyway() }] : []),
      { id: 'cancel', label: 'Back to editor', run: () => this.cancel() },
    ]);
  }

  #retry() {
    if (this.state !== S.FAILED) return;
    this.#restartClock(this.now(), this.lastStage, this.lastReadiness);
    this.lastFrameAt = null;
    this.session.clearError();
    this.#actions([{ id: 'cancel', label: 'Cancel', run: () => this.cancel() }]);
    this.#go(S.PREPARING_WORLD);
  }

  #enterAnyway() {
    this.log.warn?.(`Player entry: entering an unprepared world; still missing ${this.lastReadiness?.blockers.join(', ') || 'nothing'}.`);
    this.#release();
  }

  #release() {
    this.#restoreSweepPose();
    this.playerController.entryBlocked = false;
    this.playerController.resetInput?.();
    const session = this.session;
    this.session = null;
    this.state = S.PLAYING;
    session?.finish();
  }

  #restoreSweepPose() {
    if (this.basePose && this.heading < (this.settings.lookSweepSteps ?? 0)) this.playerController.setPose?.(this.basePose);
    this.basePose = null;
  }

  #end({ restorePose = true } = {}) {
    if (restorePose) this.#restoreSweepPose();
    else this.basePose = null;
    this.lastReadiness = null;
    this.unstable = false;
    this.playerController.entryBlocked = false;
    const session = this.session;
    this.session = null;
    this.state = S.IDLE;
    session?.finish();
  }
}
