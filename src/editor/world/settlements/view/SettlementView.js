import { frame } from '../../../../config/FrameArchitecture.js';
import { SettlementWorkTurns } from './SettlementWorkTurns.js';
import { playableRooms } from './interior/PlayableRooms.js';
import { doorwayEye } from './interior/RoomDoorways.js';
import { getSettlementVisualQualityConfig } from '../../../../config/SettlementVisualQualityConfig.js';
import { Frustum, Group, Matrix4, Sphere } from 'three/webgpu';
import { ITERATOR_PENDING } from '../../../stylized/ResumableIterator.js';
import { PerfCounters } from '../../../performance/qa/PerfCounters.js';
import { SettlementSurfaceLibrary } from '../surfaces/SettlementSurfaceLibrary.js';
import { SettlementMeshWorkerClient } from './SettlementMeshWorkerClient.js';
import { SettlementPrototypePool } from './SettlementPrototypePool.js';
import { settlementDusk } from './SettlementDusk.js';
import { placeSettlementSnow } from './SettlementSnow.js';
import { clearSkyShare } from '../../../stylized/sky/skyBounce.js';
import { updateOpeningLight } from './interior/OpeningLight.js';
import { updateSettlementSunlight } from './SettlementWindowLight.js';
import { SettlementSite } from './SettlementSite.js';
import { SettlementSkyline } from './SettlementSkyline.js';
import { TIMED_FADE_SECONDS, setTimedFadeTime } from '../../../stylized/lod/timedFade.js';
import { settlementPreparationStatus } from './SettlementPreparationStatus.js';
import { settlementPreparationFor } from '../SettlementPreparation.js';
import { ApproachPredictor } from '../approachPrediction.js';
import { settlementApproach, predictedSettlementEntries } from '../PartitionSettlementPreparation.js';
import { settlementResidencyFilter } from './SettlementPrototypeBudget.js';
import { advanceSettlementPrewarm } from './SettlementPrewarm.js';
import { updateDistrictTargets } from './SettlementDistrictLod.js';
import { settlementDistrictDrawn, settlementSelectionJob, placeSettlementRows, settlementSiteDrawn, settlementKeyCount, settlementCoverageStale } from './SettlementSelection.js';

export const SETTLEMENT_VIEW = Object.freeze({
  /** Settlements whose edge is within this many metres of the camera are drawn. */
  siteRadius: 520,
  /** Leave margin, so a town on the boundary does not flicker in and out. */
  siteHysteresis: 60,
  maxSites: 3,
  /** New meshes shown per frame; each compiles a shader pipeline on its first draw. */
  revealsPerFrame: 2,
  loadingRevealsPerFrame: 16,
  /** Full-detail meshes inside `nearIn`; they hand over to the far tier past `nearOut`. */
  nearIn: 70,
  nearOut: 84,
  /** Street furniture is drawn only this close. */
  smallRange: 95,
  /** Room interiors draw within this many metres of their 256 m cell, hidden again 10 m past it. */
  interiorRange: 60,
  interiorHysteresis: 10,
  /**
   * Buildings of an adopted site draw out to here (props stop at `smallRange`). Wide
   * enough for a whole population-sized city seen from `siteRadius`, so a site draws
   * all of its town and the skyline can step aside for it (SettlementSkyline isDrawn).
   */
  farRange: 1500,
  fadeSeconds: TIMED_FADE_SECONDS,
  /** Metres the camera may move before levels of detail are re-chosen. */
  reselectMetres: 2,
  refreshMs: 500,
  /** A focus this far from the last refresh jumped there: look round it at once, or the old place's readiness stands for it. */
  leapMetres: 120,
  /**
   * Radius, in metres, a placement is kept for round the view frustum. Generous
   * for buildings: one just off screen still throws its shadow into the street.
   */
  cullRadius: Object.freeze({ building: 34, small: 4 }),
  /** How far the camera may turn or move, as a change of its matrix, before culling is redone. */
  cullTolerance: 0.02,
  /** Frames a queued build may be starved of frame budget before it runs anyway. */
  starvationFrames: 2,
  /** Least milliseconds of work a starved slice may still do; it grows with slow frames (SettlementWorkTurns). */
  starvedSliceMs: 2,
});

const ROOM_DRAW = Object.freeze({ range: SETTLEMENT_VIEW.interiorRange, hysteresis: SETTLEMENT_VIEW.interiorHysteresis });

/**
 * Draws planned settlements: every building and prop of the plans near the
 * camera as instances of pooled workshop meshes, over paved streets.
 *
 * The plan itself is derived, never stored (see SettlementPlanner), so the view
 * holds nothing a save needs. Everything expensive is spread over frames — one
 * mesh variant, or one slice of paving, per frame — and a town fills in around
 * the player, nearest buildings first.
 */
export class SettlementView {
  /**
   * @param {() => number} [options.duskProvider] how far into evening the sky is, 0–1 (SettlementDusk)
   * @param {() => ?{ direction: object, color: object, intensity: number, hemisphere?: object, nightness?: number, look?: object }} [options.sunlightProvider]
   *   the sky's key light (sun by day, moon by night), for the light through the rooms' windows
   */
  constructor({
    terrainView,
    baseUrl = '/',
    enabled = true,
    duskProvider = () => 0,
    sunlightProvider = () => null,
    snowGroundByTile = [],
    buildingCharacterByTile = null,
    hlodConfig = null,
    hlodCoordinator = null,
    horizonCuller = null,
    labBuilder = null,
    bakedSurfaces = undefined,
    townHouses = undefined,
    townCastles = undefined,
    rockPacks = undefined,
    townPlants = true,
  }) {
    this.sunlightProvider = sunlightProvider;
    this.snowGroundByTile = snowGroundByTile;
    this.buildingCharacterByTile = buildingCharacterByTile;
    this.townPlants = townPlants;
    this.terrainView = terrainView;
    this.playableRooms = enabled ? playableRooms(terrainView) : null;
    this.duskProvider = duskProvider;
    this.enabled = enabled;
    this.hlodConfig = hlodConfig;
    this.hlodCoordinator = hlodCoordinator;
    this.horizonCuller = horizonCuller;
    this.root = new Group();
    this.root.name = 'settlement-buildings';
    this.pavingRoot = new Group();
    this.pavingRoot.name = 'settlement-paving';
    terrainView.scene.add(this.root, this.pavingRoot);
    this.prototypeBudget = getSettlementVisualQualityConfig().prototypes;
    this.pool = new SettlementPrototypePool({ budget: this.prototypeBudget, root: this.root, renderer: terrainView.renderer, baseUrl,
      worker: new SettlementMeshWorkerClient({ builder: labBuilder, townHouses, townCastles, rockPacks }),
      getDrawPreparation: () => terrainView.drawPreparation });
    const rawDistrictLod = getSettlementVisualQualityConfig().districtLod;
    const settlementHlod = hlodConfig?.enabled !== false && hlodConfig?.settlements?.enabled !== false
      ? hlodConfig?.settlements : null;
    this.districtLod = settlementHlod
      ? Object.freeze({
        ...rawDistrictLod,
        maxScreenErrorPixels: settlementHlod.maxScreenErrorPixels,
        hysteresisRatio: hlodConfig?.hysteresisRatio ?? 0.15,
      })
      : rawDistrictLod;
    this.skyline = new SettlementSkyline({
      scene: terrainView.scene,
      districtEnabled: this.districtLod.enabled,
      bakedMaterials: hlodConfig?.options?.bakedMaterials,
      getDrawPreparation: () => terrainView.drawPreparation,
      isDrawn: id => settlementSiteDrawn(this, this.sites.get(id)),
      isDistrictDrawn: (id, key) => settlementDistrictDrawn(this, this.sites.get(id), key),
      hlodCoordinator,
      horizonCuller,
      maxRadiusMeters: settlementHlod?.skylineMaxRadiusMeters ?? undefined,
      maxTowns: settlementHlod?.maxResidentSkylines ?? undefined,
    });
    this.library = new SettlementSurfaceLibrary({ renderer: terrainView.renderer, baseUrl, bakedSurfaces });
    this.sites = new Map();
    this.preparation = settlementPreparationFor(terrainView.worldStore);
    this.plans = this.preparation.plans;
    this.registry = this.preparation.registry;
    this.unsubscribePreparation = this.preparation.subscribe(() => { this.nextRefresh = 0; this.dirty = true; });
    this.generator = null;
    this.origin = { x: 0, z: 0 };
    this.nextRefresh = 0;
    this.residencyNeedsRecheck = false;
    this.lastTimestamp = null;
    this.predictor = new ApproachPredictor({ lookaheadSeconds: frame.town.lookaheadSeconds, maxLookaheadMetres: frame.town.lookaheadMetres });
    this.predictedFocus = null;
    this.selected = { x: Infinity, z: Infinity };
    /** Where the towns in reach were last looked for; null before the first look. */
    this.surveyed = null;
    this.dirty = false;
    this.fullSelectionNeeded = true;
    this.fading = false;
    this.hlodScale = 1;
    /** When the last fade of the finished pass ends; the GPU runs it until then. */
    this.fadeSettlesAt = 0;
    this.starved = 0;
    this.turns = new SettlementWorkTurns();
    this.rows = new Map();
    this.frustum = new Frustum();
    this.viewProjection = new Matrix4();
    this.culledWith = new Matrix4().makeScale(0, 0, 0);
    this.culledProjection = new Matrix4();
    /** The camera this frame, which a finished pass's coverage is checked against (SettlementSelection). */
    this.cameraMatrix = null;
    this.sphere = new Sphere();
    this.disposed = false;
  }

  cancelSelection() {
    this.selectionJob?.return();
    this.selectionJob = null;
    this.dirty = true;
    this.fullSelectionNeeded = true;
  }

  reset() {
    this.resetRooms();
    this.terrainView.interiorCells?.reset();
    this.cancelSelection();
    this.plans.release(this);
    for (const site of this.sites.values()) site.dispose();
    this.sites.clear();
    this.skyline.clear();
    this.pool.clear();
    this.rows.clear();
    this.rowPlacementState = null;
    this.residencyNeedsRecheck = false;
    this.predictor.reset();
    this.predictedFocus = null;
    this.surveyed = null;
    this.nextRefresh = 0;
    this.dirty = true;
  }

  /** Give refined rooms back and stop the workers that make them. */
  resetRooms() {
    this.playableRooms?.reset();
    this.terrainView.interiorResidency?.reset();
  }

  /** The camera jumped: until the next update has looked round the new place, nothing here is ready. */
  resurvey() { this.surveyed = null; }

  getPreparationStatus() { return settlementPreparationStatus(this); }
  hasPendingWork() {
    return this.enabled && !this.disposed && (Boolean(this.selectionJob) || this.skyline.pending > 0 || this.registry.pending > 0 || this.plans.pending > 0 || this.pool.pending > 0
      || this.terrainView.interiorCells?.pending || (this.terrainView.interiorResidency ?? this.playableRooms)?.pending || this.arriving);
  }

  /** A town in reach still lacks its streets or rooms: a load that ended now would leave them to play's trickle. */
  get arriving() {
    return this.enabled && !this.disposed && [...this.sites.values()].some(site => site.job || (site.surfaces && !site.pavingReady));
  }

  /** Adopt the settlements round `focus` (canonical metres) and drop the ones left behind. */
  refreshSites(focus, field = this.generator?.ensureSettlementField?.()) {
    const tileSize = this.terrainView.worldStore.tileSize;
    const near = field
      ? field.entriesNear(focus.x / tileSize, -focus.z / tileSize, (SETTLEMENT_VIEW.siteRadius + SETTLEMENT_VIEW.siteHysteresis) / tileSize)
      : [];
    const keep = new Set();
    for (const { entry, distance } of near) {
      if (keep.size >= SETTLEMENT_VIEW.maxSites) break;
      const id = entry.settlement.id;
      const edge = (distance - entry.reachCells) * tileSize;
      if (!this.sites.has(id) && edge > SETTLEMENT_VIEW.siteRadius) continue;
      keep.add(id);
      const plan = this.plans.get(entry, edge, this);
      if (!plan) continue;
      let ready = true;
      for (const { entry: neighbor } of field.entriesNear(entry.settlement.cellX, entry.settlement.cellZ, entry.reachCells)) {
        if (!this.plans.get(neighbor, edge, this) || !neighbor.index) ready = false;
      }
      if (!ready) continue;
      if (this.sites.has(id)) continue;
      const review = this.terrainView.interiorReview?.(entry, plan);
      const site = new SettlementSite({ entry, plan, review,
        construction: this.terrainView.interiorReview ? null : this.terrainView.interiorConstruction,
        residency: this.terrainView.interiorReview ? null : this.terrainView.interiorResidency ??
          (this.terrainView.interiorCells || this.terrainView.interiorConstruction ? null : this.playableRooms),
        cellStreamer: this.terrainView.interiorReview ? null : this.terrainView.interiorCells,
        generator: this.generator, tileSize,
        library: this.library, getDrawPreparation: () => this.terrainView.drawPreparation,
        snowGroundByTile: this.snowGroundByTile, buildingCharacterByTile: this.buildingCharacterByTile, townPlants: this.townPlants });
      this.pavingRoot.add(site.paving);
      this.sites.set(id, site);
      this.cancelSelection();
    }
    let left = false;
    for (const [id, site] of this.sites) {
      if (keep.has(id)) continue;
      site.dispose();
      this.sites.delete(id);
      if (!this.sites.size) {
        this.resetRooms();
        this.terrainView.interiorCells?.reset();
      }
      left = true;
    }
    if (!left) return;
    this.cancelSelection();
    // Retire variants no surviving site references, including shared-dressing variants.
    this.pool.prune(settlementResidencyFilter(this.sites.values()));
    this.residencyNeedsRecheck = [...this.sites.values()].some(site => !site.placements);
    this.dirty = true;
  }

  /** Request plans for settlements along the player's predicted approach path before hitting siteRadius. */
  prefetchAhead(focus, approach, field) {
    const tileSize = this.terrainView.worldStore.tileSize;
    const candidates = predictedSettlementEntries(field, focus, approach, tileSize, SETTLEMENT_VIEW.siteRadius,
      entry => this.sites.has(entry.settlement.id) || this.skyline.expected.has(entry.settlement.id));
    for (const { entry, distance } of candidates) {
      const hadPlan = Boolean(entry.plan) || this.plans.requests.has(entry.settlement.id);
      this.plans.get(entry, Math.max(SETTLEMENT_VIEW.siteRadius, distance - entry.reachCells * tileSize), this);
      if (!hadPlan) PerfCounters.inc('settlementPredictivePrefetches');
    }
  }

  /** Pre-request unique building variants of a newly dressed site so geometry and shaders warm early. */
  prewarmSiteVariants(site, focus) {
    advanceSettlementPrewarm(site, focus, this.prototypeBudget, (placement, distance) => {
      this.pool.request(placement.key, {
        style: site.plan.profile.style, kind: placement.kind, variant: placement.variant,
        surfaces: site.surfaces, architecture: placement.architecture,
      }, distance, settlementKeyCount(site, placement.key), distance <= SETTLEMENT_VIEW.nearOut + frame.town.approachMargin);
    });
  }

  /** One slice of deferred work: site preparation first, then a mesh variant. */
  advanceWork(shouldYield, loading = false) {
    // Terrain and scenery streaming can spend the whole deferred budget every
    // frame while a city loads; after `starvationFrames` of that, one unit runs anyway.
    // Behind a load every frame counts: there is no smooth play to protect yet.
    const starving = shouldYield();
    if (starving && ++this.starved < SETTLEMENT_VIEW.starvationFrames && !loading) return;
    this.starved = 0;
    // A starved slice gets a short share of the frames it waited through, and lets a site start one step even
    // when dispatch and earlier preparation have used up that budget.
    const sliceStart = performance.now();
    const sliceEnd = sliceStart + this.turns.begin(sliceStart, SETTLEMENT_VIEW.starvedSliceMs, loading);
    const yieldNow = starving ? () => performance.now() >= sliceEnd : shouldYield;
    // The worker generates variants while the site still prepares; installing takes turns with it.
    this.pool.dispatch();
    this.plans.advance(yieldNow);
    if (!starving && yieldNow()) return;
    this.skyline.advance(yieldNow);
    if (!starving && yieldNow()) return;
    for (const site of this.sites.values()) {
      if (site.job) {
        if (this.turns.takeBuildingTurn() && this.pool.advance()) {
          this.dirty = true;
          return;
        }
        const started = performance.now();
        // The streets go up while the rooms are still being prepared.
        if (!site.groundReady && site.pavingArrays) site.installPaving(yieldNow);
        if (site.advance(yieldNow)) this.dirty = true;
        PerfCounters.inc('settlementPreparationCpuMs', performance.now() - started);
        return;
      }
      if (!site.pavingReady && site.surfaces) {
        const started = performance.now();
        if (site.installPaving(yieldNow)) this.dirty = true;
        PerfCounters.inc('settlementInstallationCpuMs', performance.now() - started);
        // Paving that stopped only to wait for its shaders leaves the slice to the
        // buildings: holding them back here left a town flat for ~25 s (2026-12-03).
        if (yieldNow()) return;
        break;
      }
    }
    if ((starving || !yieldNow()) && this.pool.advance()) this.dirty = true;
  }

  /**
   * The nearest adopted town as a listener hears it: metres to its centre, its
   * radius and rank, and metres to its nearest smithy. Null out of earshot. An
   * outpost is no town: nobody is heard there.
   */
  nearestTown(focus) {
    let nearest = null;
    for (const site of this.sites.values()) {
      if (site.plan.profile.outpost) continue;
      const distance = Math.hypot(site.centre.x - focus.x, site.centre.z - focus.z);
      if (!nearest || distance < nearest.distance) nearest = { distance, site };
    }
    if (!nearest) return null;
    const { site, distance } = nearest;
    let smithy = Infinity;
    for (const { x, z } of site.smithies) smithy = Math.min(smithy, Math.hypot(x - focus.x, z - focus.z));
    return { distance, radius: site.plan.profile.radius, rank: site.plan.profile.rank, smithy };
  }

  /** The nearest ruin, watchtower, camp or den: metres to its centre, and its radius. */
  nearestOutpost(focus) {
    let nearest = null;
    for (const { plan: { profile }, centre } of this.sites.values()) {
      if (!profile.outpost) continue;
      const distance = Math.hypot(centre.x - focus.x, centre.z - focus.z);
      if (!nearest || distance < nearest.distance) nearest = { distance, radius: profile.radius };
    }
    return nearest;
  }

  /** Whether a placement, or the shadow it throws, can reach the view frustum. */
  inView(placement) {
    const radius = placement.small ? SETTLEMENT_VIEW.cullRadius.small : SETTLEMENT_VIEW.cullRadius.building;
    this.sphere.center.set(placement.x - this.origin.x, placement.y, placement.z - this.origin.z);
    this.sphere.radius = radius;
    return this.frustum.intersectsSphere(this.sphere);
  }

  /**
   * Point the culling frustum at `camera`. Returns whether the view moved enough
   * since the last cull that the visible set must be chosen again.
   */
  aim(camera) {
    const wasCulling = this.culls;
    this.culls = Boolean(camera);
    if (!camera) {
      this.cameraMatrix = null;
      return Boolean(wasCulling);
    }
    this.viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.viewProjection, camera.coordinateSystem, camera.reversedDepth);
    (this.cameraMatrix ??= new Matrix4()).copy(camera.matrixWorld);
    const now = camera.matrixWorld.elements;
    const then = this.culledWith.elements;
    let change = 0;
    for (let index = 0; index < 12; index += 1) change = Math.max(change, Math.abs(now[index] - then[index]));
    // Position is in metres, rotation in unit vectors: weigh a metre like a degree or so.
    for (let index = 12; index < 15; index += 1) change = Math.max(change, Math.abs(now[index] - then[index]) * 0.02);
    if (wasCulling && change <= SETTLEMENT_VIEW.cullTolerance
        && this.culledProjection.equals(camera.projectionMatrix)) return false;
    this.culledWith.copy(camera.matrixWorld);
    this.culledProjection.copy(camera.projectionMatrix);
    return true;
  }

  /** Every street lamp of the towns at hand, in world metres. */
  lamps() {
    return [...this.sites.values()].flatMap(site => (this.enabled && site.lamps) || []);
  }

  /**
   * @param {{ x: number, z: number }} focus what the view is centred on, in canonical metres
   * @param {number} timestamp frame time in milliseconds
   * @param {() => boolean} shouldYield whether this frame's deferred budget is spent
   * @param {?THREE.Camera} camera the active camera, in render space; placements outside its view are not drawn
   * @param {?number} hlodScale the frame's HLOD error scale; omitted, the last one given. Each frame calls
   *   this twice (frame sync and the publication lane): judging districts at two scales flipped one at its
   *   threshold every call, cancelled the selection each time and the town never settled.
   */
  update(focus, timestamp, shouldYield = () => false, camera = null, budget = null, hlodScale = null) {
    if (Number.isFinite(hlodScale) && hlodScale > 0) this.hlodScale = hlodScale;
    hlodScale = this.hlodScale;
    if (this.disposed) return;
    this.root.visible = this.enabled;
    this.pavingRoot.visible = this.enabled;
    this.skyline.root.visible = this.enabled;
    if (!this.enabled) {
      this.resetRooms();
      if (this.selectionJob) this.cancelSelection();
      return;
    }
    const view = this.terrainView;
    const generator = view.worldStore.generator;
    if (generator !== this.generator) {
      this.generator = generator;
      this.reset();
    }
    const origin = view.floatingOrigin.readState?.(this.origin) ?? Object.assign(this.origin, view.floatingOrigin.getState());
    placeSettlementSnow(origin);
    settlementDusk.value = this.duskProvider();
    const sunlight = this.sunlightProvider();
    if (sunlight) {
      updateSettlementSunlight(sunlight);
      updateOpeningLight(sunlight.hemisphere, sunlight.nightness, clearSkyShare(sunlight.look));
    }

    const leapt = !this.surveyed || Math.hypot(focus.x - this.surveyed.x, focus.z - this.surveyed.z) > SETTLEMENT_VIEW.leapMetres;
    if (leapt || timestamp >= this.nextRefresh) {
      this.surveyed = { x: focus.x, z: focus.z };
      this.nextRefresh = timestamp + SETTLEMENT_VIEW.refreshMs;
      const ahead = this.predictor.update(focus, timestamp);
      const approach = settlementApproach(view.worldPartition, focus, ahead, this.predictor.maxLookaheadMetres);
      this.predictedFocus = approach.points[0] ?? focus;
      const field = this.preparation.field(generator);
      this.plans.begin(this);
      this.refreshSites(focus, field);
      this.skyline.refresh(field, focus, view.worldStore.tileSize, entry => this.plans.get(entry,
        Math.hypot(entry.settlement.cellX * view.worldStore.tileSize - focus.x,
          -entry.settlement.cellZ * view.worldStore.tileSize - focus.z), this), new Set(this.sites.keys()));
      if (!view.worldPartition?.config.enabled || !budget?.shouldYield?.()) this.prefetchAhead(focus, approach, field);
      this.plans.end();
    }
    const moved = Math.hypot(focus.x - this.selected.x, focus.z - this.selected.z) > SETTLEMENT_VIEW.reselectMetres;
    const turned = this.aim(camera);
    if (turned) this.fullSelectionNeeded = true;
    if (moved || turned) this.dirty = true;
    const cameraY = camera?.position?.y ?? null;
    this.skyline.update(focus, origin, cameraY);
    if (this.sites.size === 0 && this.rows.size === 0 && this.plans.pending === 0 && this.registry.pending === 0 && this.skyline.pending === 0) return;

    const started = performance.now();
    setTimedFadeTime(timestamp);
    if (this.pool.reveal(budget?.warmup ? SETTLEMENT_VIEW.loadingRevealsPerFrame : SETTLEMENT_VIEW.revealsPerFrame, camera, view.scene)) {
      this.dirty = true;
      this.fullSelectionNeeded = true;
    }
    this.advanceWork(shouldYield, Boolean(budget?.warmup));
    if (this.residencyNeedsRecheck && [...this.sites.values()].every(site => site.placements)) {
      this.cancelSelection();
      this.pool.prune(settlementResidencyFilter(this.sites.values()));
      this.residencyNeedsRecheck = false;
    }
    const viewportHeight = view.viewportHeight ?? view.renderer?.domElement?.height ?? 0;
    const districtViewContext = camera && viewportHeight > 0
      ? { camera, viewportHeight: viewportHeight / hlodScale, origin }
      : null;
    let districtChanged = false;
    for (const site of this.sites.values()) {
      if (updateDistrictTargets(site, this.skyline.towns.get(site.id), focus, this.districtLod, districtViewContext)) {
        districtChanged = true;
      }
    }
    if (districtChanged) {
      this.cancelSelection();
      this.skyline.update(focus, origin, cameraY);
    }
    view.interiorCells?.update(this, focus, timestamp, ROOM_DRAW, shouldYield);
    for (const site of this.sites.values()) {
      // Textures arrive between frames; the first frame that has them re-selects.
      if (site.surfaces && !site.dressed) {
        site.dressed = true;
        this.dirty = true;
        this.fullSelectionNeeded = true;
      }
      this.prewarmSiteVariants(site, this.predictedFocus ?? focus);
      site.paving.position.set(site.centre.x - origin.x, 0, site.centre.z - origin.z);
      site.cullInteriors(focus, ROOM_DRAW.range, ROOM_DRAW.hysteresis, doorwayEye(camera, origin, site.centre));
    }
    if (!this.selectionJob && (this.dirty || (this.fading && timestamp >= this.fadeSettlesAt) || moved || turned)) {
      const fullPass = this.fullSelectionNeeded;
      this.selectionJob = settlementSelectionJob(this, { ...focus }, timestamp, SETTLEMENT_VIEW, budget, { fullPass });
      this.selected.x = focus.x; this.selected.z = focus.z;
      this.dirty = false;
      this.fullSelectionNeeded = false;
    }
    // At least one slice (SettlementSelection SLICE placements) a frame: run only on
    // spare budget, a capital's selection got none for a minute while the terrain
    // streamed, and the player stood among stand-in boxes the whole time.
    // A slow frame adds a share of its own length, or one slice of it took minutes over a city.
    let steps = 0;
    const selectionStart = performance.now();
    const selectionEnd = selectionStart + this.turns.beginSelection(selectionStart);
    while (this.selectionJob && (steps === 0 || !shouldYield() || performance.now() < selectionEnd)) {
      steps += 1;
      const step = this.selectionJob.next();
      if (step.done) {
        this.selectionJob = null; this.fading = step.value;
        // A partial pass leaves the coverage camera behind; once it is stale, re-check
        // the whole town, or a player who stops there sees the massing return for good.
        for (const site of this.sites.values()) {
          if (settlementCoverageStale(this, site)) { this.dirty = true; this.fullSelectionNeeded = true; break; }
        }
      }
      else if (step.value === ITERATOR_PENDING) break;
    }
    view.interiorResidency?.update(this, focus, camera, timestamp, shouldYield);
    if (this.playableRooms && this.playableRooms.profile.mode !== 'base' && !view.interiorResidency &&
        !view.interiorReview && !view.interiorConstruction && !view.interiorCells) {
      this.playableRooms.update(this, focus, camera, timestamp, shouldYield);
    } else this.playableRooms?.air?.reset();
    placeSettlementRows(this);
    this.pool.groups.update(camera, view.scene);
    PerfCounters.inc('settlementViewCpuMs', performance.now() - started);
  }

  dispose() {
    this.disposed = true;
    this.unsubscribePreparation();
    this.reset();
    this.playableRooms?.air?.shaft.pane.dispose();
    this.playableRooms?.atlas?.dispose();
    this.pool.dispose();
    this.skyline.dispose();
    this.library.dispose();
    this.root.removeFromParent();
    this.pavingRoot.removeFromParent();
  }
}
