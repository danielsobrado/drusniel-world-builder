import { meadowSeason, setMeadowDay } from './meadowSeasons.js';
import { vegetationVisualTime } from '../VegetationVisualClock.js';
import { applyMeadowGrowth } from './MeadowGrowthUpdates.js';
import { resolveMeadowGrowth } from './meadowGrowthProfiles.js';
import { PerfCounters } from '../../performance/qa/PerfCounters.js';
import { Vector3 } from 'three/webgpu';
import { createMeadowBladeMaterial } from './meadowBladeMaterial.js';
import { createMeadowCardMaterial, loadMeadowCardAtlas } from './meadowCardMaterial.js';
import { createMeadowBandTemplate, createMeadowTemplate } from './meadowGrassGeometry.js';
import {
  LOD_ORDER, bandStemCount, lodThresholds, selectLod,
} from './meadowGrassLayout.js';
import { MeadowGroundSampler } from './MeadowGroundSampler.js';
import { MeadowInteractionMap } from './MeadowInteractionMap.js';
import { MeadowCompactionPool } from './MeadowCompactionPool.js';
import { spellWorldEnabled } from '../../vfx/render/SpellWorldLight.js';
import { MeadowTileLayer } from './MeadowTileLayer.js';
import { createMeadowUniforms } from './meadowUniforms.js';
import { meadowBladeBoundsPadding, meadowCardBoundsPadding } from './MeadowPageBounds.js';
import { visibleCardReach } from './cardVisibilityReach.js';

// Per layer and frame. A dense tile (~560 KB) still publishes alone, and one
// oversized tile may always progress; several small sparse or card tiles may
// share a frame instead of each waiting a full frame for its turn.
const MAX_PUBLICATION_BYTES = 768 * 1024;
const MAX_PUBLICATIONS_PER_FRAME = 4;
const CARD_ATLAS = 'assets/ground/meadow/meadow-grass-cards.webp';

/**
 * The meadow grass, ported from grass-test's `GrassField` and `FarGrassField`.
 *
 *  - *Blades* to `maxDistance`: individual blades at the meadow's real scale on
 *    chunk-aligned tiles, four LOD bands that cut segments and thin the stand,
 *    with pages grouped by band and cross-section.
 *  - *Cards* beyond, to `far.distance`: billboard clumps of ~180 stems at two
 *    triangles each, handed over by a screen-door dissolve so neither layer is
 *    blended.
 *  - The terrain's painted ground cover carries the green past the cards.
 *
 * Both layers compact tiles nearest-first under one per-frame time budget.
 */
/** The spell press-and-mark map: 4 texels a metre over 64 m round the player. */
const SPELL_GROUND_RESOLUTION = 256;
const SPELL_GROUND_WORLD_SIZE_M = 64;

export class MeadowGrassField {
  /**
   * @param {object} options
   * @param {object} options.scene
   * @param {object} options.terrainView InfiniteTerrainView
   * @param {object} options.config stylizedSurface
   * @param {object} options.settings resolveMeadowGrassConfig()
   * @param {object} options.tuning GrassTuning
   * @param {() => object | null} [options.forestFieldProvider]
   * @param {() => object[]} [options.rockPlacementsProvider] canonical rock placements
   * @param {object | null} [options.skyView] for ambient sky fill
   * @param {string} [options.baseUrl]
   */
  constructor({
    scene, terrainView, config, settings, tuning, forestFieldProvider, skyView = null, baseUrl = '/',
    rockPlacementsProvider = () => [], treePlacementsProvider = null, bushPlacementsProvider = null,
    debrisPlacementsProvider = null, debrisFootprintsProvider = null,
  }) {
    this.terrainView = terrainView;
    this.settings = settings;
    this.shapeOverrides = config.grass?.meadow?.shapes ?? null;
    this.tuning = tuning.uniforms;
    this.dirtBladeCut = config.dirt.bladeCut;
    this.forward = new Vector3();
    this.viewCone = { x: 0, z: 0, tangent: 1 };
    this.canonical = { x: 0, z: 0 };
    this.skyView = skyView;
    this.preparer = typeof Worker === 'function' ? new MeadowCompactionPool() : null;
    // The player's body stamp, built before the uniforms that read it. Its window is
    // render space, like the blades, but the ground it tests the body sphere against
    // is asked in canonical coordinates, because that is how the terrain answers.
    this.interactionOrigin = { x: 0, z: 0 };
    this.interaction = settings.interaction
      ? new MeadowInteractionMap({
        resolution: settings.interaction.resolution,
        worldSize: settings.interaction.worldSize,
        recoverySpeed: settings.interaction.recoverySpeed,
        strength: settings.interaction.strength,
        bodyRadius: settings.interaction.bodyRadius,
        trailHalfLife: settings.trailHalfLife,
        uploadIntervalFrames: settings.interaction.uploadIntervalFrames,
        getHeight: (x, z) => terrainView.getCanonicalHeight(
          x + this.interactionOrigin.x,
          z + this.interactionOrigin.z,
        ),
      })
      : null;
    // Spells press and mark the meadow in their own, wider and coarser map: a
    // blast 30 m out is outside the body stamp's window, and the body's trail
    // should not pay for a bigger texture every frame. It only uploads while a
    // spell has ink in it.
    this.spellGround = this.interaction && spellWorldEnabled
      ? new MeadowInteractionMap({
        resolution: SPELL_GROUND_RESOLUTION,
        worldSize: SPELL_GROUND_WORLD_SIZE_M,
        recoverySpeed: settings.interaction.recoverySpeed,
        uploadIntervalFrames: settings.interaction.uploadIntervalFrames,
      })
      : null;
    this.uniforms = createMeadowUniforms(settings, this.interaction, this.spellGround);
    this.uniforms.season = meadowSeason(config.grass.meadow ?? settings);
    this.ground = new MeadowGroundSampler({
      terrainView,
      tileIds: config.grass.tileIds,
      shapeTable: settings.shapeTable,
      growth: settings.growth,
      pathConfig: config.path,
      forestFieldProvider,
      forestFloorConfig: config.trees?.forestFloor ?? null,
      rockPlacementsProvider,
      treePlacementsProvider,
      bushPlacementsProvider,
      debrisPlacementsProvider,
      debrisFootprintsProvider,
      rocks: config.rocks ?? null,
    });
    const far = settings.far;
    const lodDetails = LOD_ORDER.slice(1).map(band => settings.lod[band].detail);
    const bladeTemplates = Object.fromEntries(LOD_ORDER.map((band, lodIndex) => [band, createMeadowBandTemplate(settings, band, {
      detail: settings.lod[band].detail,
      count: bandStemCount(settings.tileSize, settings.lod[band].density, settings.clump?.blades ?? 1),
      tileSize: settings.tileSize,
      lodDetails,
      lodIndex,
      clump: settings.clump,
    })]));
    this.bladeMaterial = createMeadowBladeMaterial({
      uniforms: this.uniforms,
      tuning: tuning.uniforms,
      config,
      // With cards taking over, the last band's stems are dissolved, not retired.
      bandCount: far ? LOD_ORDER.length - 1 : LOD_ORDER.length,
      handoff: Boolean(far),
      tileSize: settings.tileSize,
    });
    const thresholds = lodThresholds(settings.maxDistance, settings.lod);
    // About half a second of running ahead of a density boundary. Preparation
    // uses the same shared deadline; the drawn band and viewing range stay put.
    const preparationLead = settings.tileSize;
    this.bladeBoundsPadding = meadowBladeBoundsPadding(this.uniforms, this.tuning, this.dirtBladeCut);
    this.blades = new MeadowTileLayer({
      scene,
      name: 'meadow-grass',
      getDrawPreparation: () => this.terrainView.drawPreparation,
      lazyPages: config.enhancements?.regionalResourceBudget === true,
      tileSize: settings.tileSize,
      templates: bladeTemplates,
      material: this.bladeMaterial,
      selectBand: (nearest) => selectLod(nearest, thresholds),
      selectPreparationBand: (nearest) => selectLod(Math.max(0, Math.sqrt(nearest) - preparationLead) ** 2, thresholds),
      reach: settings.maxDistance + preparationLead,
      ground: this.ground,
      preparer: this.preparer,
      boundsPadding: this.bladeBoundsPadding,
      maxPublicationBytes: MAX_PUBLICATION_BYTES,
      maxPublicationsPerFrame: MAX_PUBLICATIONS_PER_FRAME,
    });
    this.cards = null;
    if (far) {
      this.atlas = loadMeadowCardAtlas(`${baseUrl}${CARD_ATLAS}`);
      this.cardMaterial = createMeadowCardMaterial({
        uniforms: this.uniforms, tuning: tuning.uniforms, config, atlas: this.atlas,
      });
      const cardTemplate = createMeadowTemplate({
        detail: 1, count: bandStemCount(far.tileSize, far.density), tileSize: far.tileSize, cards: true,
      });
      const templates = { cards: cardTemplate };
      if (far.sparseStart < far.distance) {
        templates.horizon = createMeadowTemplate({
          detail: 1, count: bandStemCount(far.tileSize, far.sparseDensity), tileSize: far.tileSize, cards: true,
        });
      }
      const start = this.uniforms.cardFadeIn.value.x;
      this.cardDistance = far.distance;
      this.baseCardDistance = far.distance;
      this.baseFarFade = this.uniforms.farFade.value.clone();
      this.cardBoundsPadding = meadowCardBoundsPadding(this.uniforms);
      this.cards = new MeadowTileLayer({
        scene,
        name: 'meadow-grass-cards',
        getDrawPreparation: () => this.terrainView.drawPreparation,
        lazyPages: config.enhancements?.regionalResourceBudget === true,
        tileSize: far.tileSize,
        templates,
        material: this.cardMaterial,
        // Include tiles in the incoming overlap, including small card tiles
        // entirely inside the blade range.
        selectBand: (nearest, farthest) => {
          if (nearest >= this.cards.reach ** 2 || farthest <= start ** 2) return null;
          return templates.horizon && nearest >= far.sparseStart ** 2 ? 'horizon' : 'cards';
        },
        reach: far.distance,
        ground: this.ground,
        preparer: this.preparer,
        boundsPadding: this.cardBoundsPadding,
        maxPublicationBytes: MAX_PUBLICATION_BYTES,
        maxPublicationsPerFrame: MAX_PUBLICATIONS_PER_FRAME,
      });
    }
    this.stats = {};
  }

  setRegionalCardReach(factor) {
    if (!this.cards) return;
    const minimum = this.uniforms.cardFadeIn.value.y + this.cards.tileSize;
    const distance = Math.min(this.baseCardDistance, Math.max(minimum, this.baseCardDistance * factor));
    if (distance === this.cardDistance) return;
    this.cardDistance = distance;
    this.cards.reach = distance;
    const fadeWidth = this.baseFarFade.y - this.baseFarFade.x;
    this.uniforms.farFade.value.set(Math.max(this.uniforms.cardFadeIn.value.y, distance - fadeWidth), distance);
    this.cards.layoutState[4] = Number.NaN;
  }

  /**
   * V08: the regional limit and the proven-visibility factor, taking the smaller. The layout is
   * invalidated only when tile membership changes; the fade follows the continuous distance.
   */
  setVisibleCardReach(regionalFactor, visibilityFactor) {
    if (!this.cards) return;
    this.cards.trackCardVisibility = true;
    const { distance, membership } = visibleCardReach({
      base: this.baseCardDistance, regionalFactor, visibilityFactor,
      fadeIn: this.uniforms.cardFadeIn.value.y, tileSize: this.cards.tileSize,
    });
    if (distance !== this.cardDistance) {
      this.cardDistance = distance;
      const fadeWidth = this.baseFarFade.y - this.baseFarFade.x;
      this.uniforms.farFade.value.set(Math.max(this.uniforms.cardFadeIn.value.y, distance - fadeWidth), distance);
    }
    if (membership === this.cards.reach) return;
    this.cards.reach = membership;
    this.cards.layoutState[4] = Number.NaN;
    this.visibleReachRebuilds = (this.visibleReachRebuilds ?? 0) + 1;
  }

  setRegionalCardBudget(budget, camera) {
    if (!this.cards || !camera || !this.terrainView.focusChunk) return;
    const focus = this.terrainView.focusChunk;
    const origin = this.terrainView.floatingOrigin.getState();
    const size = this.terrainView.chunkWorldSize;
    if (!(size > 0)) return;
    this.cards.regionalCardBudgetEnabled = true;
    const cameraChunk = {
      chunkX: Math.floor((camera.position.x + origin.x) / size),
      chunkZ: Math.floor(-(camera.position.z + origin.z) / size),
    };
    const signature = budget.pressured.size === 0 ? 'unpressured'
      : `${budget.revision}:${size}:${focus.chunkX}:${focus.chunkZ}:${cameraChunk.chunkX}:${cameraChunk.chunkZ}`;
    if (signature === this.regionalCardBudgetSignature) return;
    this.regionalCardBudgetSignature = signature;
    const anchor = { chunkX: focus.chunkX, chunkZ: focus.chunkZ };
    this.cards.countFactorForTile = budget.pressured.size === 0 ? null
      : (x, z, halfSize) => budget.cardFactor(
        x, z, halfSize, anchor, cameraChunk, size, this.uniforms.cardFadeIn.value.y,
      );
    this.cards.layoutState[4] = Number.NaN;
  }

  setGrowth(source) {
    applyMeadowGrowth(this,resolveMeadowGrowth(source,undefined,this.shapeOverrides,this.settings.growth));
  }

  get meshes() {
    return [...this.blades.meshes, ...(this.cards?.meshes ?? [])];
  }

  syncLight() {
    const sky = this.skyView;
    if (!sky?.hemisphere) return;
    this.uniforms.skyColor.value.copy(sky.hemisphere.color).multiplyScalar(sky.hemisphere.intensity / Math.PI);
  }

  /**
   * @param {number} timestamp
   * @param {object} camera
   * @param {{ x: number, y: number, z: number } | null} [body] the player's feet in
   *   render space, or null to let the pressed grass stand back up
   */
  update(timestamp, camera, body = null, shouldYield = null, budgetProvider = null) {
    this.updateFrame(timestamp, camera, body);
    this.prepareFrame(shouldYield, budgetProvider);
  }

  beginFrame(timestamp) {
    this.publicationFrame = timestamp;
    this.blades.beginFrame(timestamp);
    this.cards?.beginFrame(timestamp);
  }

  updateFrame(timestamp, camera, body = null) {
    if (!camera) return;
    this.beginFrame(timestamp);
    const origin = this.terrainView.floatingOrigin.getState();
    this.interactionOrigin.x = origin.x;
    this.interactionOrigin.z = origin.z;
    const canonical = this.canonical;
    canonical.x = camera.position.x + origin.x;
    canonical.z = camera.position.z + origin.z;
    let viewCone = null;
    if (camera.getWorldDirection) {
      camera.getWorldDirection(this.forward);
      const length = Math.hypot(this.forward.x, this.forward.z);
      if (length > 0.01) {
        viewCone = this.viewCone;
        viewCone.x = this.forward.x / length;
        viewCone.z = this.forward.z / length;
        viewCone.tangent = Math.tan((camera.fov ?? 60) * Math.PI / 360) * (camera.aspect ?? 1);
      }
    }
    if (this.uniforms.season) setMeadowDay(this.uniforms.season.value, this.skyView?.dayCount ?? 0, this.settings.seasonDays);
    // Tiles are stamped with the clock their fade is drawn by.
    const visualTime = vegetationVisualTime(timestamp / 1000);
    if (timestamp > this.lastTimestamp && visualTime <= this.uniforms.time.value) {
      this.blades.settleArrivals(visualTime);
      this.cards?.settleArrivals(visualTime);
    }
    this.lastTimestamp = timestamp;
    this.uniforms.time.value = visualTime;
    this.uniforms.origin.value.set(origin.x, origin.z);
    this.syncLight();
    const bladePadding = meadowBladeBoundsPadding(this.uniforms, this.tuning, this.dirtBladeCut);
    if (bladePadding !== this.bladeBoundsPadding) {
      this.bladeBoundsPadding = bladePadding;
      this.blades.batches.setBoundsPadding(bladePadding);
    }
    if (this.cards) {
      const cardPadding = meadowCardBoundsPadding(this.uniforms);
      if (cardPadding !== this.cardBoundsPadding) {
        this.cardBoundsPadding = cardPadding;
        this.cards.batches.setBoundsPadding(cardPadding);
      }
    }
    const dtSeconds = this.lastInteractionTime == null ? 0 : Math.max(0,(timestamp-this.lastInteractionTime)/1000);
    this.lastInteractionTime=timestamp;
    this.interaction?.update(body,{dtSeconds});
    this.spellGround?.update(body ?? camera.position, { stamp: false,dtSeconds });
    // While no spell has ink in the map the blades skip reading it altogether.
    if (this.uniforms.spellGround) this.uniforms.spellGround.active.value = this.spellGround.hasMarksOrPress() ? 1 : 0;
    this.blades.reserveRecovery = true;
    this.blades.workRunner = this.workRunner;
    this.ground.beginFrame();
    const noBuildDeadline = performance.now();
    this.blades.update(canonical, origin, noBuildDeadline, visualTime, viewCone, false, timestamp);
    this.cards?.update(canonical, origin, noBuildDeadline, visualTime, viewCone, false, timestamp);
    this.frameInputs ??= {};
    const focus=this.terrainView.focusChunk;
    const frame = this.frameInputs;
    frame.epoch = this.terrainView.worldStore?.worldStateEpoch;
    frame.baseRevision = this.terrainView.worldStore?.baseTerrainRevision;
    frame.canonical = canonical;
    frame.origin = origin;
    frame.timestamp = timestamp;
    frame.viewCone = viewCone;
    frame.focusX = focus?.chunkX ?? null;
    frame.focusZ = focus?.chunkZ ?? null;
  }

  prepareFrame(shouldYield = null, budgetProvider = null) {
    if (!this.frameInputs) return;
    const { canonical, origin, timestamp, viewCone } = this.frameInputs;
    const focus = this.terrainView.focusChunk;
    // A following camera and predictive streaming can legitimately occupy
    // different chunks. Reject only inputs from a superseded terrain focus.
    if (this.frameInputs.epoch !== this.terrainView.worldStore?.worldStateEpoch
      || this.frameInputs.baseRevision !== this.terrainView.worldStore?.baseTerrainRevision
      || (focus?.chunkX??null)!==this.frameInputs.focusX
      || (focus?.chunkZ??null)!==this.frameInputs.focusZ) return;
    const startedAt = performance.now();
    const deadline = shouldYield?.() ? startedAt : startedAt + this.settings.buildBudgetMs;
    this.blades.workBudgetProvider = budgetProvider;
    this.blades.workBudgetMs = this.settings.buildBudgetMs;
    this.blades.workRunner = this.workRunner;
    if (this.cards) {
      this.cards.workBudgetProvider = budgetProvider;
      this.cards.workBudgetMs = this.settings.buildBudgetMs;
      this.cards.workRunner = this.workRunner;
    }
    // Blades first: the ground under the player matters more than the horizon.
    const visualTime = vegetationVisualTime(timestamp / 1000);
    this.blades.update(canonical, origin, deadline, visualTime, viewCone, true, this.publicationFrame);
    this.cards?.update(canonical, origin, deadline, visualTime, viewCone, true, this.publicationFrame);
    if (this.cards?.trackCardVisibility) {
      PerfCounters.set('vegetationCardRequested', this.cards.stats.requested ?? 0);
      PerfCounters.set('vegetationCardPublished', this.cards.stats.stems);
      PerfCounters.set('vegetationCardTiles', this.cards.stats.tiles);
      PerfCounters.set('vegetationCardPublicationBytes', this.cards.batchBudget.used);
    }
    PerfCounters.set('meadowVisibleMissingTiles', this.blades.stats.visibleMissing + (this.cards?.stats.visibleMissing ?? 0));
    PerfCounters.set('meadowVisibleCapacityLagTiles', this.blades.stats.visibleCapacityLag + (this.cards?.stats.visibleCapacityLag ?? 0));
    PerfCounters.set('meadowInViewMissingTiles', this.blades.stats.inViewMissing + (this.cards?.stats.inViewMissing ?? 0));
    PerfCounters.set('meadowInViewCapacityLagTiles', this.blades.stats.inViewCapacityLag + (this.cards?.stats.inViewCapacityLag ?? 0));
    PerfCounters.inc('meadowGrassMs', performance.now() - startedAt);
  }

  getState() {
    const blades = this.blades.getState();
    const cards = this.cards?.getState() ?? null;
    let bladeTriangles = 0;
    for (const page of this.blades.batches.surfaceResidencyPages()) {
      bladeTriangles += page.geometry.instanceCount * page.geometry.index.count / 3;
    }
    const cardTriangles = (cards?.stems ?? 0) * 2;
    return {
      blades,
      cards,
      tiles: blades.tiles + (cards?.tiles ?? 0),
      building: blades.building + (cards?.building ?? 0),
      stems: blades.stems,
      triangles: bladeTriangles + cardTriangles,
      bladeTriangles,
      cardTriangles,
    };
  }

  /**
   * The floating origin moved by (dx, dz). The stamp's window moves with the world,
   * so re-basing is not the player moving: scrolling the ink here would smear the
   * trail the player never touched.
   */
  /** A creature's body on the ground at a render-space point: folds the blades as the player's does. */
  pressBody(x, z, radius) {
    this.interaction?.pressDisc(x, z, radius, this.interaction.strength, 0.35);
  }

  /** Metres from the player the press map reaches; a body farther out leaves no stamp. */
  get pressReach() { return this.interaction ? this.interaction.worldSize / 2 : 0; }

  clearTransientInteraction() {
    this.interaction?.clearPress();this.lastInteractionTime=null;
  }

  shiftOrigin(dx, dz) {
    this.interaction?.shiftOrigin(dx, dz);
    this.spellGround?.shiftOrigin(dx, dz);
  }

  dispose() {
    this.preparer?.dispose();
    this.blades.dispose();
    this.cards?.dispose();
    this.bladeMaterial.dispose();
    this.cardMaterial?.dispose();
    this.atlas?.dispose();
    this.interaction?.dispose();
    this.spellGround?.dispose();
  }
}
