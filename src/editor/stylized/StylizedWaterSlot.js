import { ALL_WATER_FEATURES, waterFeatureProfile } from './WaterFeatureProfile.js';
import { planWaterFieldUpload, applyWaterFieldUpload } from './WaterFieldPublication.js';
import { WATER_SLOT_OPTIONS } from './SharedWaterMaterials.js';
import { TERRAIN_SLOT_KEY } from '../materials/TerrainSlotBindings.js';
import * as THREE from 'three/webgpu';
import { uniform } from 'three/tsl';
import {
  PERF_COUNTER_WATER_CHUNKS_WET,
  PERF_COUNTER_WATER_CHUNKS_DRY,
  PERF_COUNTER_WATER_CHUNKS_REFRACTIVE,
  PERF_COUNTER_WATER_UPLOAD_BYTES,
  PerfCounters,
} from '../performance/qa/PerfCounters.js';
import { WATER_FLOW_CHANNELS, waterFieldHasCoverage, waterFieldSurfaceRange, halfToFloat } from '../water/WaterField.js';
import { WATER_KIND_OCEAN } from '../water/WaterConstants.js';
import { createSlotGeometry, fitSlotBoundsToRange } from '../world/TerrainSlotBounds.js';
import { createStylizedWaterMaterial } from './StylizedWaterMaterial.js';
import { SEA_SWELL_PHASE_COUNT, seaSwellPhaseOrigin } from '../water/SeaSwell.js';
import { waterfallPatternOrigin } from './WaterfallShading.js';
import { createWaterPatternOrigins } from './WaterPatternOrigins.js';
import { updateWaterVisualClock } from '../water/WaterVisualClock.js';
import { REFRACTION_CHUNK_RADIUS } from '../water/WaterRefraction.js';
import { CASCADE_CANDIDATES } from '../water/fft/OceanFftConstants.js';
import { writeCascadeUvOrigins } from '../water/fft/OceanFftCoordinates.js';
import { OCEAN_SWELL_MODES, oceanSwellHeadroom, oceanSwellHorizontalHeadroom } from '../water/OceanSwellState.js';
import { oceanSwellSpatialPhase } from '../water/OceanSwellModes.js';

const OCEAN_FFT_TILES = CASCADE_CANDIDATES.map((cascade) => cascade.tileSizeMeters);

const WATER_FIELD_CHANNELS = 4;

export class StylizedWaterSlot {
  constructor({ terrainSlot, terrainView, config, sunDirection = null, sharedMaterials = null, adaptiveMesh = null }) {
    this.terrainSlot = terrainSlot;
    this.terrainView = terrainView;
    this.config = config;
    this.sharedMaterials = sharedMaterials;
    this.adaptiveMesh = adaptiveMesh;
    this.oceanRefinementEligible = false;
    this.oceanRefined = false;
    this.oceanRefinementWeight = uniform(0);
    this.time = uniform(0);
    this.surfaceOrigin = uniform(0);
    // Each swell component's phase at this chunk's centre, in double precision.
    this.seaPhaseOrigin = Array.from({ length: SEA_SWELL_PHASE_COUNT }, () => uniform(0));
    this.rippleOrigin = uniform(new THREE.Vector2());
    // This chunk's centre wrapped for the fall strands, in double precision.
    this.patternOrigin = uniform(new THREE.Vector2());
    // Offshore FFT cascade UV origins (u0, v0, u1, v1) at this chunk's centre, in double precision.
    this.oceanFftOrigin = uniform(new THREE.Vector4());
    // Long swell (PR I.6) mode phases at this chunk's centre, four per vec4, in double precision.
    this.oceanSwellOrigin = Array.from({ length: OCEAN_SWELL_MODES.length / 4 }, () => uniform(new THREE.Vector4()));
    // Every surface pattern's origin at this chunk's centre, in double precision.
    this.surfacePatterns = createWaterPatternOrigins(config.water);
    this.seaPhaseDescriptor = null;
    this.fieldSize = terrainView.chunkSize + 1;
    this.waterFieldPixels = new Uint16Array(
      this.fieldSize * this.fieldSize * WATER_FIELD_CHANNELS,
    );
    this.waterFlowPixels = new Uint8Array(
      this.fieldSize * this.fieldSize * WATER_FLOW_CHANNELS,
    );
    // A still current (0.5 encodes zero) with no fall and no plunge.
    for (let index = 0; index < this.waterFlowPixels.length; index += WATER_FLOW_CHANNELS) {
      this.waterFlowPixels[index] = 128;
      this.waterFlowPixels[index + 1] = 128;
    }
    this.waterFieldTexture = new THREE.DataTexture(
      this.waterFieldPixels,
      this.fieldSize,
      this.fieldSize,
      THREE.RGBAFormat,
      THREE.HalfFloatType,
    );
    this.waterFieldTexture.magFilter = THREE.LinearFilter;
    this.waterFieldTexture.minFilter = THREE.LinearFilter;
    this.waterFieldTexture.generateMipmaps = false;
    this.waterFieldTexture.colorSpace = THREE.NoColorSpace;
    this.waterFieldTexture.unpackAlignment = 1;
    this.waterFieldTexture.needsUpdate = true;
    this.waterFlowTexture = new THREE.DataTexture(
      this.waterFlowPixels,
      this.fieldSize,
      this.fieldSize,
      THREE.RGBAFormat,
      THREE.UnsignedByteType,
    );
    this.waterFlowTexture.magFilter = THREE.LinearFilter;
    this.waterFlowTexture.minFilter = THREE.LinearFilter;
    this.waterFlowTexture.generateMipmaps = false;
    this.waterFlowTexture.colorSpace = THREE.NoColorSpace;
    this.waterFlowTexture.unpackAlignment = 1;
    this.waterFlowTexture.needsUpdate = true;
    this.waterAppearancePixels = new Uint8Array(this.fieldSize * this.fieldSize * 4);
    this.waterAppearanceTexture = new THREE.DataTexture(this.waterAppearancePixels, this.fieldSize, this.fieldSize);
    this.waterAppearanceTexture.minFilter = this.waterAppearanceTexture.magFilter = THREE.NearestFilter;
    this.waterAppearanceTexture.generateMipmaps = false;
    this.waterAppearanceTexture.needsUpdate = true;
    this.waterObstaclePixels = new Uint8Array(this.fieldSize * this.fieldSize * 2);
    this.waterObstacleTexture = new THREE.DataTexture(this.waterObstaclePixels, this.fieldSize, this.fieldSize, THREE.RGFormat);
    this.waterObstacleTexture.minFilter = this.waterObstacleTexture.magFilter = THREE.LinearFilter;
    this.waterObstacleTexture.generateMipmaps = false; this.waterObstacleTexture.needsUpdate = true;
    this.uploadedPage = null;
    this.uploadedFieldRevision = -1;
    this.hasWaterCoverage = false;
    /** Ocean in this chunk: only then does it read the offshore FFT. */
    this.hasOceanWater = false;
    const terrainData = terrainSlot.mesh.userData?.[TERRAIN_SLOT_KEY];
    if (terrainData) terrainData.waterSlot = this;
    this.materialOptions = {
      surfaceMaskTexture: terrainSlot.surfaceMaskTexture,
      waterFieldTexture: this.waterFieldTexture,
      waterFlowTexture: this.waterFlowTexture,
      waterAppearanceTexture: this.waterAppearanceTexture,
      waterObstacleTexture: this.waterObstacleTexture,
      waterFieldSize: this.fieldSize,
      waterSurfaceOrigin: this.surfaceOrigin,
      chunkCenter: terrainSlot.chunkCenter,
      chunkWorldSize: terrainView.chunkWorldSize,
      time: this.time,
      config,
      seaPhaseOrigin: this.seaPhaseOrigin,
      rippleOrigin: this.rippleOrigin,
      patternOrigin: this.patternOrigin,
      oceanFftOrigin: this.oceanFftOrigin,
      oceanRefinementWeight: this.oceanRefinementWeight,
      oceanMorphEnabled: adaptiveMesh !== null,
      oceanSwellOrigin: this.oceanSwellOrigin,
      surfacePatterns: this.surfacePatterns,
      sunDirection,
    };
    this.features = ALL_WATER_FEATURES;
    this.material = sharedMaterials?.placeholder ?? this.createMaterial(false);
    // Built on first approach to water, never up front: a material carrying the
    // viewport-texture nodes costs the whole frame a colour copy, a depth copy
    // and a mip chain, so a session that never nears water must never create it.
    this.refractiveMaterial = null;
    this.refractionPrewarmed = false;
    this.baseGeometry = createSlotGeometry(terrainView.geometry);
    this.mesh = new THREE.Mesh(this.baseGeometry, this.material);
    this.mesh.userData[WATER_SLOT_OPTIONS] = this.materialOptions;
    this.mesh.rotation.x = -Math.PI / 2;
    this.mesh.visible = false;
    this.mesh.userData.skipWarmup = true;
    this.mesh.userData.deferInitialPreparation = true;
    this.mesh.renderOrder = 2;
    this.mesh.name = `stylized-water-${terrainSlot.slotIndex}`;
    terrainView.scene.add(this.mesh);
  }

  releaseRegionalMaterials() {
    if (!this.sharedMaterials || !this.config.enhancements?.regionalResourceBudget) return;
    this.terrainView.drawPreparation?.cancel?.(this.mesh);
    this.material = this.sharedMaterials.placeholder;
    this.refractiveMaterial = null;
    this.refractionPrewarmed = false;
    this.mesh.material = this.material;
    this.mesh.visible = false;
  }

  createMaterial(enableRefraction) {
    if (this.sharedMaterials) return this.sharedMaterials.get(this.materialOptions, enableRefraction, this.features);
    const material = createStylizedWaterMaterial({
      ...this.materialOptions,
      enableRefraction,
      features: this.features,
    });
    material.side = THREE.DoubleSide;
    material.needsUpdate = true;
    return material;
  }

  /**
   * Whether this chunk is close enough to the camera to be worth refracting.
   *
   * The shader fades refraction to zero before the nearest possible edge of
   * the first omitted chunk. Far slots can then skip the viewport copies.
   */
  isWithinRefractionRange() {
    const focus = this.terrainView.focusChunk;
    const descriptor = this.terrainSlot.descriptor;
    if (!focus || !descriptor) return false;
    return Math.abs(descriptor.chunkX - focus.chunkX) <= REFRACTION_CHUNK_RADIUS
      && Math.abs(descriptor.chunkZ - focus.chunkZ) <= REFRACTION_CHUNK_RADIUS;
  }

  resolveMaterial() {
    if (!this.hasWaterCoverage || !this.isWithinRefractionRange()) return this.material;
    const material = this.ensureRefractiveMaterial();
    const preparation = this.terrainView.drawPreparation;
    if (preparation && !preparation.isMaterialReady(this.mesh, material)) {
      preparation.requestMaterial(this.mesh, material);
      return this.material;
    }
    return material;
  }

  ensureRefractiveMaterial() {
    if (this.refractiveMaterial === null) {
      this.refractiveMaterial = this.createMaterial(true);
    }
    return this.refractiveMaterial;
  }

  validateField(page) {
    if (page.waterFieldWidth !== this.fieldSize || page.waterFieldHeight !== this.fieldSize
        || page.waterFieldPixels?.length !== this.waterFieldPixels.length
        || page.waterFlowWidth !== this.fieldSize || page.waterFlowHeight !== this.fieldSize
        || page.waterFlowPixels?.length !== this.waterFlowPixels.length
        || page.waterAppearancePixels?.length !== this.waterAppearancePixels.length) {
      throw new Error('Terrain page water fields do not match their render slot.');
    }
  }

  uploadField(page, plan = null) {
    this.validateField(page);
    if (this.oceanRefined) this.setOceanRefinement(null);
    plan ??= planWaterFieldUpload(this, page);
    applyWaterFieldUpload(this, page, plan);
    this.surfaceOrigin.value = page.waterFieldSurfaceOrigin ?? 0;
    this.uploadedPage = page;
    this.uploadedFieldRevision = page.waterFieldRevision ?? 0;
    // Recomputed per upload rather than carried on the page, so a runtime edit
    // that floods or drains this chunk re-decides whether it draws.
    this.hasWaterCoverage = waterFieldHasCoverage(this.waterFieldPixels);
    this.hasRiverWater = this.waterAppearancePixels.some((value, index) => index % 4 === 0 && value === 3);
    this.hasOceanWater = this.waterAppearancePixels.some((value, index) => index % 4 === 0 && value === WATER_KIND_OCEAN);
    this.oceanRefinementEligible = this.adaptiveMesh !== null && this.hasOceanWater && this.isDeepOceanPage();
    const uploadedBytes = plan.bytes;
    PerfCounters.inc(PERF_COUNTER_WATER_UPLOAD_BYTES, uploadedBytes);
    PerfCounters.inc('textureBytesUploaded', uploadedBytes);
    if (this.hasWaterCoverage) {
      const range = waterFieldSurfaceRange(this.waterFieldPixels);
      const origin = page.waterFieldSurfaceOrigin ?? 0;
      fitSlotBoundsToRange(
        this.mesh.geometry, range.min + origin, range.max + origin,
        // The long swell's storm-ceiling amplitude rides on top of the authored waves' 6 m.
        this.terrainView.chunkWorldSize, 6 + oceanSwellHeadroom()
          + (this.sharedMaterials?.oceanFft?.geometryFields && this.hasOceanWater
            ? this.config.water.sea.offshoreFft.mesh.shortWaveMaxHeightMeters ?? 0.5 : 0),
        this.hasOceanWater ? oceanSwellHorizontalHeadroom() : 0,
      );
    }
  }

  isDeepOceanPage() {
    const { depthEndMeters, shoreEndMeters } = this.adaptiveMesh;
    for (let i = 0; i < this.waterFieldPixels.length; i += 4) {
      if (this.waterAppearancePixels[i] !== WATER_KIND_OCEAN || this.waterAppearancePixels[i + 2] !== 0
        || halfToFloat(this.waterFieldPixels[i]) < (this.sharedMaterials?.oceanFft?.geometryFields ? 1 : 0.99)
        || halfToFloat(this.waterFieldPixels[i + 2]) < depthEndMeters
        || halfToFloat(this.waterFieldPixels[i + 3]) < shoreEndMeters) return false;
    }
    return true;
  }

  prepareOceanRefinement(source) {
    if (!this.refinedGeometry) this.refinedGeometry = createSlotGeometry(source);
    return this.refinedGeometry;
  }

  setOceanRefinement(source, weight = 1) {
    this.oceanRefinementWeight.value = source ? weight : 0;
    if (Boolean(source) === this.oceanRefined) return;
    const old = this.mesh.geometry;
    if (source) this.prepareOceanRefinement(source);
    const next = source ? this.refinedGeometry : this.baseGeometry;
    next.boundingBox = old.boundingBox?.clone() ?? null;
    next.boundingSphere = old.boundingSphere?.clone() ?? null;
    next.userData.boundsVersion = (old.userData.boundsVersion ?? 0) + 1;
    this.mesh.geometry = next;
    this.oceanRefined = Boolean(source);
  }

  update(timestamp, publicationBudget = null) {
    if (!this.config.water.enabled) {
      this.mesh.visible = false;
      this.hasWaterCoverage = false;
      this.hasOceanWater = false;
      this.hasRiverWater = false;
      this.uploadedPage = null;
      this.releaseRegionalMaterials();
      this.terrainView.drawPreparation?.cancel?.(this.mesh);
      return;
    }
    this.time.value = updateWaterVisualClock(timestamp / 1000);
    const descriptor = this.terrainSlot.descriptor;
    const page = this.terrainSlot.page;
    const ready = Boolean(
      this.terrainSlot.mesh.visible
      && descriptor
      && page?.waterFieldPixels
      && page?.waterFlowPixels,
    );
    if (!ready) {
      this.terrainView.drawPreparation?.cancel?.(this.mesh);
      this.mesh.visible = false;
      this.hasWaterCoverage = false;
      this.hasOceanWater = false;
      this.hasRiverWater = false;
      this.uploadedPage = null;
      this.releaseRegionalMaterials();
      this.mesh.userData.skipWarmup = true;
      this.mesh.userData.deferInitialPreparation = true;
      return;
    }
    if (page !== this.uploadedPage
        || (page.waterFieldRevision ?? 0) !== this.uploadedFieldRevision) {
      const features = waterFeatureProfile(page);
      if (!features) {
        this.terrainView.drawPreparation?.cancel?.(this.mesh);
        this.hasWaterCoverage = false;
        this.hasOceanWater = false;
        this.hasRiverWater = false;
        this.mesh.visible = false;
        this.mesh.userData.skipWarmup = true;
        this.mesh.userData.deferInitialPreparation = true;
        this.uploadedPage = page;
        this.uploadedFieldRevision = page.waterFieldRevision ?? 0;
        this.seaPhaseDescriptor = null;
        this.releaseRegionalMaterials();
        PerfCounters.inc(PERF_COUNTER_WATER_CHUNKS_DRY);
        PerfCounters.inc('waterDryUploadsSkipped');
        return;
      }
      this.validateField(page);
      const plan = planWaterFieldUpload(this, page);
      if (publicationBudget && !publicationBudget.canPublish(plan.bytes)) {
        // A reused terrain slot must not show the previous chunk's water.
        if (this.uploadedPage !== page) {
          this.mesh.visible = false;
          this.hasWaterCoverage = false;
          this.hasOceanWater = false;
          this.hasRiverWater = false;
        }
        else this.mesh.position.copy(this.terrainSlot.mesh.position);
        PerfCounters.inc('waterPublicationDeferred');
        return;
      }
      this.uploadField(page, plan);
      if (this.sharedMaterials && (this.features !== features || this.material === this.sharedMaterials.placeholder)) {
        this.terrainView.drawPreparation?.cancel?.(this.mesh);
        this.features = features;
        this.material = this.createMaterial(false);
        this.refractiveMaterial = null;
        this.refractionPrewarmed = false;
      }
    }
    // A chunk with no coverage anywhere must not draw. Its fragments would all
    // discard on alpha, but the refraction branch samples the viewport colour
    // and depth textures, and three.js copies both for the entire frame as soon
    // as one water mesh is submitted — so a dry chunk still costs the whole
    // scene a backbuffer copy, a depth copy and a mip chain.
    this.mesh.visible = this.hasWaterCoverage;
    PerfCounters.inc(
      this.hasWaterCoverage ? PERF_COUNTER_WATER_CHUNKS_WET : PERF_COUNTER_WATER_CHUNKS_DRY,
    );
    if (!this.hasWaterCoverage) return;
    this.mesh.userData.skipWarmup = false;
    this.mesh.userData.deferInitialPreparation = false;
    const preparation = this.terrainView.drawPreparation;
    if (preparation && !preparation.isMaterialReady(this.mesh, this.material)) {
      preparation.requestMaterial(this.mesh, this.material);
      this.mesh.visible = false;
    }
    const material = this.mesh.visible ? this.resolveMaterial() : this.material;
    if (this.mesh.material !== material) this.mesh.material = material;
    if (material === this.refractiveMaterial) {
      PerfCounters.inc(PERF_COUNTER_WATER_CHUNKS_REFRACTIVE);
    }
    this.mesh.position.copy(this.terrainSlot.mesh.position);
    if (descriptor !== this.seaPhaseDescriptor) {
      this.waterObstaclePixels.fill(0); this.waterObstacleTexture.needsUpdate = true;
      this.seaPhaseDescriptor = descriptor;
      seaSwellPhaseOrigin(descriptor.centerWorldX, descriptor.centerWorldZ)
        .forEach((phase, index) => { this.seaPhaseOrigin[index].value = phase; });
      const tileSize = this.terrainView.worldStore.tileSize;
      this.rippleOrigin.value.set(
        Math.round(descriptor.originCellX * tileSize),
        Math.round(descriptor.originCellZ * tileSize),
      );
      const [patternX, patternZ] = waterfallPatternOrigin(descriptor.centerWorldX, descriptor.centerWorldZ);
      this.patternOrigin.value.set(patternX, patternZ);
      const [u0, v0, u1, v1] = writeCascadeUvOrigins(descriptor.centerWorldX, descriptor.centerWorldZ, OCEAN_FFT_TILES, [0, 0, 0, 0]);
      this.oceanFftOrigin.value.set(u0, v0, u1, v1);
      this.oceanSwellOrigin.forEach((origin, v) => origin.value.set(...[0, 1, 2, 3].map((j) =>
        oceanSwellSpatialPhase(OCEAN_SWELL_MODES[4 * v + j], descriptor.centerWorldX, descriptor.centerWorldZ))));
      this.surfacePatterns.update(descriptor.centerWorldX, descriptor.centerWorldZ);
    }
  }

  dispose() {
    this.terrainView.drawPreparation?.cancel?.(this.mesh);
    const terrainData = this.terrainSlot.mesh.userData?.[TERRAIN_SLOT_KEY];
    if (terrainData?.waterSlot === this) delete terrainData.waterSlot;
    this.terrainView.scene.remove(this.mesh);
    this.waterFieldTexture.dispose();
    this.waterFlowTexture.dispose();
    this.waterAppearanceTexture.dispose();
    this.waterObstacleTexture.dispose();
    if (!this.sharedMaterials) {
      this.material.dispose();
      this.refractiveMaterial?.dispose();
    }
  }
}
