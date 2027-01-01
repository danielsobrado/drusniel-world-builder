import { exteriorExits } from './IndoorOptics.js';
import * as THREE from 'three/webgpu';
import { LocationScene } from './LocationScene.js';
import { PerfCounters } from '../performance/qa/PerfCounters.js';

const STORAGE_KEY = 'drusniel_instanced_locations';
const IDLE = 'idle', TRANSITION = 'transition', INSIDE = 'inside';
const FAILURE_NOTICE_MS = 2600;
const TURNED_AWAY = 'The guards know what you have done, and turn you away.';

/**
 * Where the player will come back to the surface, when the session resumes inside a
 * location; null otherwise. Start-up loads the world round this place: round the
 * map's centre its work was thrown away on the way out.
 */
export function savedSurfaceAnchor(storage, search = '') {
  if (new URLSearchParams(search).has('location')) return null;
  try {
    const anchor = JSON.parse(storage?.getItem(STORAGE_KEY) ?? 'null')?.active?.anchor;
    return Number.isFinite(anchor?.x) && Number.isFinite(anchor?.z) ? { x: anchor.x, z: anchor.z } : null;
  } catch {
    return null;
  }
}

const nextPaint = () => new Promise((resolve) => {
  requestAnimationFrame(() => requestAnimationFrame(resolve));
});

/**
 * Enters and leaves instanced locations.
 *
 * Three things stay separate: the world (which keeps its state and simply is
 * not drawn while the player is inside), the persisted record (which site is
 * active, the surface anchor to return to, per-site history), and the one
 * prepared `LocationScene`. Entry swaps only after preparation. An opt-in
 * surface return commits before warmup, so the outgoing scene can retire
 * without drawing either scene until the restoration stage completes.
 */
export class LocationRuntime {
  /**
   * @param {object} deps
   * @param {object} deps.catalog from `resolveLocationCatalog`
   * @param {Record<string, object>} deps.generators by generator key
   * @param {THREE.WebGPURenderer} deps.renderer
   * @param {import('../ui/LoadingTracker.js').LoadingTracker} deps.loading
   * @param {object} deps.playerController
   * @param {object} deps.viewModeController
   * @param {object} deps.cameraCutCoordinator
   * @param {object} deps.floatingOrigin
   * @param {{ show(text: string): void }} deps.prompt
   * @param {string} deps.baseUrl
   * @param {string} deps.walkMode the view mode id for walking
   * @param {Storage|null} [deps.storage]
   * @param {?import('./SettlementEntrances.js').SettlementEntrances} [deps.entrances] ways down from towns
   * @param {() => ?object} [deps.readSky] the sky over the world now (SkyClock.read)
   * @param {?import('../people/made/BodyShop.js').BodyShop} [deps.bodies] makes the people seen in a location
   * @param {() => { roster?: import('../actors/WorldSimRoster.js').WorldSimRoster, nameplate?: import('../actors/ResidentNameplate.js').ResidentNameplate }} [deps.simulated]
   *   the World Simulator's people, and the plate with the name of who stands near
   * @param {() => void} [deps.abandonWorldEntry] ends a pending entry into the world (PlayerEntryTransition)
   * @param {?import('./TownNeeds.js').TownNeeds} [deps.townNeeds] what each town's own city has to hold
   */
  constructor(deps) {
    Object.assign(this, deps);
    this.storage = deps.storage ?? null;
    this.readSky = deps.readSky ?? (() => null);
    this.simulated = deps.simulated ?? (() => ({}));
    this.abandonWorldEntry = deps.abandonWorldEntry ?? (() => {});
    /** Loads the surface behind a session that resumed inside (SurfaceBackgroundLoad); set once the world exists. */
    this.surfaceLoad = null;
    this.state = IDLE;
    this.current = null;
    this.anchor = null;
    this.nearEntrance = null;
    this.barred = false;
    this.worldRenderer = null;
    this.surfaceReturnHold = false;
    /** The opaque curtain is up and the next place is being prepared: nothing behind it needs drawing. */
    this.covered = false;
    this.record = this.#read();
  }

  /** Keep the world frame suspended until the surface return can draw. */
  get active() {
    return this.current !== null || this.surfaceReturnHold;
  }

  get activeSiteId() {
    return this.current?.site.id ?? null;
  }

  get activeSite() {
    return this.current?.site ?? null;
  }

  #read() {
    try {
      const parsed = JSON.parse(this.storage?.getItem(STORAGE_KEY) ?? 'null');
      return { active: parsed?.active ?? null, sites: parsed?.sites ?? {} };
    } catch (error) {
      console.warn('Instanced location record was unreadable; starting clean.', error);
      return { active: null, sites: {} };
    }
  }

  #write() {
    try {
      this.storage?.setItem(STORAGE_KEY, JSON.stringify(this.record));
    } catch (error) {
      console.warn('Could not persist instanced location state.', error);
    }
  }

  /** Where to put the player back: canonical world coordinates, never render-space ones. */
  #captureAnchor() {
    const view = this.viewModeController, player = this.playerController;
    const focus = view.readFocusWorld({ x: 0, z: 0 });
    const canonical = this.floatingOrigin.toCanonical(focus.x, focus.z);
    return { x: canonical.x, z: canonical.z, yaw: player.yaw, pitch: player.pitch, mode: view.mode };
  }

  #themeFor(site) {
    const tips = site.theme.tips ?? [];
    return {
      key: site.themeKey, subtitle: site.subtitle, color: site.theme.color, accent: site.theme.accent,
      tip: tips.length > 0 ? tips[(this.record.sites[site.id]?.visits ?? 0) % tips.length] : '',
    };
  }

  /** The simulated people of the town a site belongs to, as they are now. Ids only mean the same town on the same map. */
  #namedOf({ settlement }) {
    const document = settlement ? this.simulated().roster?.settlement(settlement.id) : null;
    return document && document.name === settlement.name ? document : null;
  }

  /** Follows the simulator, which may have lived on while the player slept, and shows who stands near. */
  #followPeople(feet) {
    const { residents, site } = this.current, named = residents ? this.#namedOf(site) : null;
    if (named && named !== residents.named) residents.name(named);
    this.simulated().nameplate?.update(residents?.met ?? [], { x: feet.x, y: feet.footY ?? feet.y, z: feet.z });
  }

  /** A town's own city is laid out for what that town holds. */
  async #furnished(site) {
    if (!site.settlement) return site;
    const needs = await this.townNeeds?.of(site.settlement), named = this.#namedOf(site);
    return { ...site, named, params: needs ? { ...site.params, needs } : site.params };
  }

  /**
   * Travels to a site. Resolves true once the player is standing in it, false if
   * another transition was running or this one failed (the player is then
   * wherever they were).
   */
  async enter(siteId, { spawnId = 'entry' } = {}) {
    if (this.disposed || this.state === TRANSITION) return false;
    const site = this.catalog.site(siteId);
    const generator = this.generators[site.generatorKey];
    const returnTo = this.state;
    this.state = TRANSITION;
    const player = this.playerController;
    const anchor = this.anchor ?? this.#captureAnchor();
    // Walk first, then open the loading screen: entering walk mode opens its own
    // streaming notice, and the newest loading session is the one shown.
    if (this.viewModeController.mode !== this.walkMode) {
      // Not one world frame from the new eye: it would plan trees and grass for a view nobody sees, and the way
      // back would then build their shaders in the first frames after the curtain.
      this.covered = true;
      this.viewModeController.setMode(this.walkMode, { spawn: this.viewModeController.readFocusWorld({ x: 0, z: 0 }) });
    }
    player.cutBlocked = true;
    player.resetInput();
    this.nearEntrance = null;
    this.prompt.show('');
    const session = this.loading.begin({
      title: site.title, steps: this.catalog.policy.phases, presentation: 'cinematic', theme: this.#themeFor(site),
    });
    let failed = null;
    const preparation = new AbortController();
    this.preparation = preparation;
    try {
      session.start('resolve-manifest');
      await nextPaint();
      this.covered = true;
      const next = await LocationScene.prepare({
        resolveSite: id => this.catalog.site(id),
        site: await this.#furnished(site), generator, quality: this.catalog.quality, baseUrl: this.baseUrl, renderer: this.renderer,
        camera: player.camera, decorationBudget: this.decorationBudget, structureBudget: this.structureBudget, atmosphericBudget: this.atmosphericBudget,
        signal: preparation.signal, hour: this.readSky()?.hour, bodies: this.bodies,
        progress: async (stepId) => { preparation.signal.throwIfAborted(); session.start(stepId); await nextPaint(); },
      });
      if (preparation.signal.aborted) {
        next.dispose();
        preparation.signal.throwIfAborted();
      }
      const spawn = next.spawns[spawnId] ?? next.spawns.entry;
      session.start('activate');
      // The swap: no await from here until the player stands in the new scene.
      const previous = this.current;
      if (next.optics) {
        const portals = exteriorExits(next.exits, site.links, id => this.catalog.site(id));
        next.optics.enter(portals, previous?.optics);
      }
      this.#takeRenderer(next.baseExposure, Boolean(next.postProcessing));
      this.current = next;
      this.covered = false;
      this.nearExit = null;
      this.anchor = anchor;
      next.nav.lastGround = spawn.y;
      player.groundOverride = next.nav;
      // A pending way into the world waits on frames that now stop: it would hold the player for good.
      this.abandonWorldEntry();
      player.emit?.();
      // The hero's body lives in the world scene; inside a location the view is first person.
      if (this.viewModeController.isThirdPerson) this.viewModeController.toggleCameraView();
      player.placeAt(spawn);
      // World-only HUD pieces (streaming notice, scenic tour) hide while this is set.
      document.body.dataset.location = site.id;
      previous?.dispose();
      const history = this.record.sites[site.id] ?? { visits: 0 };
      this.record.sites[site.id] = { ...history, visits: history.visits + 1, discovered: true };
      this.record.active = { siteId: site.id, anchor, ...(site.settlement ? { settlement: site.settlement } : {}) };
      this.#write();
      this.state = INSIDE;
      this.surfaceResidency?.begin(anchor);
      this.exitStage?.begin(anchor);
    } catch (error) {
      failed = error;
      if (preparation.signal.aborted) {
        this.state = this.current ? INSIDE : IDLE;
        session.finish();
        return false;
      }
      console.error(`Entering location "${siteId}" failed; staying put.`, error);
      session.fail(error);
      this.state = returnTo;
    } finally {
      if (this.preparation === preparation) this.preparation = null;
      this.covered = false;
      player.cutBlocked = false;
    }
    if (failed) await new Promise((resolve) => { setTimeout(resolve, FAILURE_NOTICE_MS); });
    session.finish();
    return !failed;
  }

  /** Leaves the active location for the surface anchor recorded on the way in. */
  async exit() {
    if (this.disposed || this.state !== INSIDE || !this.current || !this.anchor) return false;
    this.state = TRANSITION;
    this.surfaceLoad?.stop();
    this.exitStage?.stop();
    const player = this.playerController, anchor = this.anchor, leaving = this.current;
    player.cutBlocked = true;
    player.resetInput();
    this.prompt.show('');
    const session = this.loading.begin({
      title: this.catalog.returnTheme.title, steps: this.catalog.policy.exitPhases, presentation: 'cinematic',
      theme: { ...this.catalog.returnTheme, subtitle: `Leaving ${leaving.site.title}` },
    });
    let failed = null;
    const preparation = new AbortController();
    this.preparation = preparation;
    try {
      session.start('release');
      await nextPaint();
      preparation.signal.throwIfAborted();
      const early = this.surfaceResidency?.enabled
        && this.surfaceResidency.settings.surfaceEarlyLocationRetirementEnabled
        && this.surfaceResidency.evicted.size > 0;
      if (early) {
        // Commit the return before disposing the outgoing scene. Neither scene draws during restoration.
        this.surfaceReturnHold = true;
        const before = this.renderer.info?.memory?.total;
        this.#commitSurfaceReturn(anchor, leaving);
        PerfCounters.inc('locationSurface.earlyLocationRetirements');
        await nextPaint();
        preparation.signal.throwIfAborted();
        const after = this.renderer.info?.memory?.total;
        PerfCounters.set('locationSurface.earlyRetirementAccountedBytes',
          Number.isFinite(before) && Number.isFinite(after) ? Math.max(0, before - after) : 0);
      }
      await this.surfaceResidency?.restore(preparation.signal, { renderHeld: early });
      preparation.signal.throwIfAborted();
      if (!early) this.#commitSurfaceReturn(anchor, leaving);
      this.surfaceReturnHold = false;
      session.start('return');
      if (anchor.mode === this.walkMode) {
        await this.cameraCutCoordinator.cut({ x: anchor.x, z: anchor.z, yaw: anchor.yaw, pitch: anchor.pitch, mode: 'player',
          ...(this.exitStage ? { stagedExit: true } : {}) });
      } else {
        this.viewModeController.setMode(anchor.mode);
      }
    } catch (error) {
      failed = error;
      if (preparation.signal.aborted) {
        session.finish();
        return false;
      }
      console.error('Returning to the surface failed.', error);
      session.fail(error);
    } finally {
      if (this.preparation === preparation) this.preparation = null;
      this.surfaceReturnHold = false;
      if (!this.current && this.surfaceResidency?.phase !== 'disposed') this.surfaceResidency?.reset?.();
      player.cutBlocked = false;
      this.state = this.current ? INSIDE : IDLE;
    }
    if (failed) await new Promise((resolve) => { setTimeout(resolve, FAILURE_NOTICE_MS); });
    session.finish();
    return !failed;
  }

  #commitSurfaceReturn(anchor, leaving) {
    const player = this.playerController;
    this.simulated().nameplate?.update([], null);
    this.current = null;
    this.nearExit = null;
    this.anchor = null;
    player.groundOverride = null;
    delete document.body.dataset.location;
    this.record.active = null;
    this.#write();
    try {
      this.#returnRenderer();
      const render = this.floatingOrigin.toRender(anchor.x, anchor.z);
      player.placeAt({ x: render.x, z: render.z, y: player.getGroundHeight(render.x, render.z), yaw: anchor.yaw, pitch: anchor.pitch });
    } finally {
      leaving.dispose();
    }
  }

  /** The world's post chain owns tone mapping; a location with its own post chain does too, otherwise direct ACES. */
  #takeRenderer(exposure, hasPostProcessing = false) {
    const renderer = this.renderer;
    this.worldRenderer ??= { toneMapping: renderer.toneMapping, exposure: renderer.toneMappingExposure };
    renderer.toneMapping = hasPostProcessing ? THREE.NoToneMapping : THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = hasPostProcessing ? 1 : exposure;
  }

  #returnRenderer() {
    if (!this.worldRenderer) return;
    this.renderer.toneMapping = this.worldRenderer.toneMapping;
    this.renderer.toneMappingExposure = this.worldRenderer.exposure;
    this.worldRenderer = null;
  }

  /** One frame of the active location, in place of the world's. */
  frame(timestamp) {
    if (this.surfaceReturnHold || !this.current) return;
    const view = this.viewModeController;
    if (this.state === INSIDE) this.surfaceLoad?.update(timestamp, view.camera, this.worldRenderer);
    view.update(timestamp);
    const camera = view.camera;
    this.current.update(camera, this.readSky());
    if (this.current.postProcessing) {
      this.current.postProcessing.render(camera);
    } else {
      if (this.current.optics) this.renderer.toneMappingExposure = this.current.baseExposure * this.current.optics.scale;
      this.renderer.render(this.current.scene, camera);
    }
    if (this.state !== INSIDE) return;
    const feet = this.playerController.state;
    // Nothing is given back while the surface is still being loaded for the way out.
    if (!this.surfaceLoad?.active) {
      const allowWarmup = this.exitStage?.update(timestamp, this.current, feet) ?? true;
      this.surfaceResidency?.update(undefined, this.current, feet, allowWarmup);
    }
    this.#followPeople(feet);
    const exit = this.current.exitNear(feet.x, feet.footY ?? feet.y, feet.z);
    this.nearExit = exit;
    this.prompt.show(exit ? exit.label : '');
  }

  /** One world frame: offers the way down where a walking player stands in a town's entrance. */
  surfaceFrame() {
    if (!this.entrances || this.state !== IDLE) return;
    const view = this.viewModeController, player = this.playerController;
    let entrance = null;
    if (view.mode === this.walkMode && !player.cutBlocked && !player.entryBlocked && !player.uiBlocked) {
      const focus = view.readFocusWorld({ x: 0, z: 0 });
      const { x, z } = this.floatingOrigin.toCanonical(focus.x, focus.z);
      entrance = this.entrances.at(x, z);
    }
    const barred = Boolean(entrance && this.#namedOf(entrance)?.guards?.turnAway);
    if (entrance === this.nearEntrance && barred === this.barred) return;
    this.nearEntrance = entrance;
    this.barred = barred;
    if (barred) this.prompt.show(TURNED_AWAY, { kind: 'portal', target: entrance.settlement.name, action: '', key: '', snippet: TURNED_AWAY });
    else this.prompt.show(entrance?.label ?? '');
  }

  /**
   * Capture-phase key handler; returns true when it claimed the key. Inside a location or at the way into one, the
   * interact key is not the world's doors'. Belongs in `attachCaptureHotkey`: a walking player swallows every later one.
   */
  handleKey(event) {
    if (event.code !== this.catalog.policy.interactCode || this.playerController.uiBlocked || this.viewModeController.paused) return false;
    if (event.target?.closest?.('input, textarea, select, [contenteditable]')) return false;
    if (!this.active) {
      if (!this.nearEntrance || this.state !== IDLE) return false;
      if (!event.repeat && !this.barred) void this.enter(this.catalog.settlementSite(this.nearEntrance.settlement).id);
      return true;
    }
    if (!event.repeat && this.state === INSIDE && this.nearExit) void this.useExit(this.nearExit);
    return true;
  }

  /** Takes a way out: on to the site it is linked to in the catalog, or back to the surface. */
  useExit(exit) {
    const link = this.current.site.links[exit.id];
    return link ? this.enter(link.site, { spawnId: link.spawn }) : this.exit();
  }

  /**
   * Resumes a session: `?location=<site>` opens that site; otherwise a save made
   * inside a location puts the player back in it, keeping its surface anchor.
   */
  async restore(search) {
    const requested = new URLSearchParams(search).get('location');
    const saved = this.record.active;
    try {
      if (requested) return await this.enter(requested);
      if (saved?.settlement && Object.hasOwn(this.catalog.entrances, saved.settlement.realm)) this.catalog.settlementSite(saved.settlement);
      if (saved && this.catalog.sites.has(saved.siteId)) {
        this.anchor = saved.anchor;
        const entered = await this.enter(saved.siteId);
        if (entered) this.surfaceLoad?.begin(this.anchor);
        else { this.anchor = null; this.record.active = null; this.#write(); }
        return entered;
      }
    } catch (error) {
      console.error('Could not restore the instanced location.', error);
    }
    return false;
  }

  dispose() {
    this.disposed = true;
    this.preparation?.abort();
    this.surfaceReturnHold = false;
    this.surfaceLoad?.stop();
    this.exitStage?.stop();
    this.surfaceResidency?.dispose();
    this.current?.dispose();
    this.current = null;
    this.nearExit = null;
    this.state = IDLE;
    this.playerController.groundOverride = null;
    this.#returnRenderer();
  }
}
