import * as THREE from 'three/webgpu';
import { validateUnderwaterConfig } from './UnderwaterConfig.js';
import { advanceUnderwaterBlend, mixNumber, resolveWaterlineNearPlane } from './UnderwaterTransition.js';
import { resolveWaterQualityFeatures } from './WaterQuality.js';
import { UnderwaterCausticsPostProcess } from './UnderwaterCausticsPostProcess.js';
import { getCanonicalOffshoreGeography } from './TerrainWaterQueries.js';
import { setUnderwaterBlend } from './underwaterState.js';
import { withPreparationFrame } from '../../render/preparation/DrawPreparation.js';

const MAX_DELTA_SECONDS = 0.1;
const SKY_HIDE_THRESHOLD = 0.98;

function cloneColor(value, fallback) {
  return value?.isColor ? value.clone() : new THREE.Color(fallback);
}

export class UnderwaterViewController {
  constructor({ terrainView, playerController, config }) {
    this.terrainView = terrainView;
    this.playerController = playerController;
    this.skyMesh = terrainView.scene.getObjectByName('stylized-sky-dome') ?? null;
    this.cloudMaskMesh = terrainView.godRays?.cloudMaskScene
      ?.getObjectByName('stylized-cloud-transmission-dome') ?? null;
    this.hemisphere = terrainView.scene.children.find((child) => child.isHemisphereLight) ?? null;
    this.directional = terrainView.scene.children.find((child) => child.isDirectionalLight) ?? null;
    this.config = validateUnderwaterConfig(config);
    this.scene = terrainView.scene;
    this.camera = playerController.camera;
    this.blend = 0;
    this.lastTimestamp = null;
    this.surfaceBackground = cloneColor(this.scene.background, '#0a100c');
    this.surfaceFogColor = cloneColor(this.scene.fog?.color, '#9ab4c0');
    this.surfaceFogDensity = this.scene.fog?.density ?? 0;
    // Latch existence once. Diving creates a temporary FogExp2; re-reading
    // existence from the live scene after surfacing would leak that fog forever.
    this.originalFogExists = Boolean(this.scene.fog?.isFogExp2);
    this.surfaceNearPlane = this.camera.near;
    this.nearPlaneTightened = false;
    this.waterlineNearState = { enabled: false, surfaceHeight: null };
    this.surfaceHemisphereIntensity = this.hemisphere?.intensity ?? 0;
    this.surfaceDirectionalIntensity = this.directional?.intensity ?? 0;
    this.surfaceSkyVisible = this.skyMesh?.visible ?? true;
    this.surfaceCloudVisible = this.cloudMaskMesh?.visible ?? true;
    this.godRays = terrainView.godRays ?? null;
    this.originalGodRaysRender = this.godRays?.render ?? null;
    if (this.godRays && this.originalGodRaysRender) {
      this.godRays.render = (camera) => (
        this.blend > 0 || this.playerController.getStatus().headSubmerged
          ? false
          : this.originalGodRaysRender.call(this.godRays, camera)
      );
    }
    this.underwaterBackground = new THREE.Color(config.backgroundColor);
    this.underwaterFogColor = new THREE.Color(config.fogColor);
    // Keep this identity across preparation, dives, and surface restoration so
    // the renderer can reuse the prepared fog graph on the first dive.
    this.underwaterFog = new THREE.FogExp2(this.underwaterFogColor, config.fogDensity);
    this.appliedBackground = new THREE.Color();
    this.appliedFogColor = new THREE.Color();
    this.appliedFogDensity = this.surfaceFogDensity;

    const waterVisual = terrainView.stylizedConfig?.water ?? {};
    const quality = resolveWaterQualityFeatures(waterVisual);
    this.causticsPostProcess = quality.projectedCaustics && waterVisual.projectedCaustics
      ? new UnderwaterCausticsPostProcess({
        renderer: terrainView.renderer,
        scene: terrainView.scene,
        config: waterVisual.projectedCaustics,
        qualityStrength: quality.projectedCausticStrength,
        optics: config.optics,
        seaOptics: waterVisual.sea?.enabled === false ? { enabled: false } : waterVisual.sea?.optics,
        waterQuality: waterVisual.qualityTier,
        floatingOrigin: terrainView.floatingOrigin,
        waterSlots: () => terrainView.stylizedSurface?.waterSlots ?? [],
        waterlineRange: waterVisual.optics?.surfaceTransitionDepth,
        // FFT caustics where the surface view runs the offshore FFT (`offshoreFft.caustics`).
        offshoreFft: waterVisual.sea?.enabled === false ? null : waterVisual.sea?.offshoreFft,
        oceanFft: () => terrainView.stylizedSurface?.oceanFft?.binding ?? null,
        offshoreGeography: (x, z) => getCanonicalOffshoreGeography(terrainView, x, z),
      })
      : null;
    this.originalTerrainRender = terrainView.render;
    this.originalTerrainPrewarm = terrainView.prewarmPostProcessing;
    this.causticsRenderHook = null;
    this.causticsPrewarmHook = null;
    if (this.causticsPostProcess) {
      this.causticsRenderHook = (camera) => {
        if (this.causticsPostProcess.isActiveForCamera(camera)) {
          terrainView.beforeMainRender?.(camera);
          this.causticsPostProcess.render(camera);
          terrainView.afterMainRender?.(camera);
          return undefined;
        }
        return this.originalTerrainRender.call(terrainView, camera);
      };
      this.causticsPrewarmHook = (camera) => {
        const original = this.originalTerrainPrewarm?.call(terrainView, camera) ?? false;
        // Only an active player can submerge, so the editor's camera never dives.
        if (camera.isOrthographicCamera) return original;
        // ShadowNode caches by camera + node-frame ID. Surface and underwater
        // warmups must not share that ID, or the latter skips its shadow draws
        // and their material variants compile on the first dive instead.
        const prewarmProjected = () => withPreparationFrame(terrainView.renderer, null,
          () => this.causticsPostProcess.prewarm(camera));
        const previousFog = this.scene.fog;
        let projected;
        try {
          if (!previousFog?.isFogExp2) this.scene.fog = this.underwaterFog;
          projected = prewarmProjected();
          const skyVisible = this.skyMesh?.visible;
          try {
            if (this.skyMesh) this.skyMesh.visible = false;
            prewarmProjected();
          } finally {
            if (this.skyMesh) this.skyMesh.visible = skyVisible;
          }
        } finally {
          this.scene.fog = previousFog;
        }
        return Boolean(original || projected);
      };
      terrainView.render = this.causticsRenderHook;
      terrainView.prewarmPostProcessing = this.causticsPrewarmHook;
    }
  }

  captureSurfaceEnvironment() {
    if (this.blend > 0) return;
    this.surfaceBackground.copy(cloneColor(this.scene.background, '#0a100c'));
    if (this.originalFogExists && this.scene.fog?.isFogExp2) {
      this.surfaceFogColor.copy(this.scene.fog.color);
      this.surfaceFogDensity = this.scene.fog.density;
    }
    if (!this.nearPlaneTightened) this.surfaceNearPlane = this.camera.near;
    if (this.hemisphere) this.surfaceHemisphereIntensity = this.hemisphere.intensity;
    if (this.directional) this.surfaceDirectionalIntensity = this.directional.intensity;
    if (this.skyMesh) this.surfaceSkyVisible = this.skyMesh.visible;
    if (this.cloudMaskMesh) this.surfaceCloudVisible = this.cloudMaskMesh.visible;
  }

  /** Under water, anything that rewrote the fog or lights since our last frame (the sky's look) is the new surface. */
  adoptSurfaceWrites() {
    const fog = this.scene.fog;
    if (fog?.isFogExp2 && Math.abs(fog.density - this.appliedFogDensity) > 1e-6) this.surfaceFogDensity = fog.density;
    if (fog?.isFogExp2 && !fog.color.equals(this.appliedFogColor)) this.surfaceFogColor.copy(fog.color);
    if (this.hemisphere && this.hemisphere.intensity !== this.appliedHemisphereIntensity) {
      this.surfaceHemisphereIntensity = this.hemisphere.intensity;
    }
    if (this.directional && this.directional.intensity !== this.appliedDirectionalIntensity) {
      this.surfaceDirectionalIntensity = this.directional.intensity;
    }
  }

  applyEnvironment() {
    const opticalMedium = Boolean(this.causticsPostProcess?.opticsState);
    this.appliedBackground.copy(this.surfaceBackground).lerp(this.underwaterBackground, opticalMedium ? 0 : this.blend);
    this.scene.background = this.appliedBackground;

    if (!this.scene.fog?.isFogExp2) {
      this.scene.fog = this.underwaterFog;
    }
    this.appliedFogColor.copy(this.surfaceFogColor).lerp(this.underwaterFogColor, this.blend);
    this.scene.fog.color.copy(this.appliedFogColor);
    this.appliedFogDensity = mixNumber(
      this.surfaceFogDensity,
      opticalMedium ? 0 : this.config.fogDensity,
      this.blend,
    );
    this.scene.fog.density = this.appliedFogDensity;

    const lightBlend = mixNumber(1, opticalMedium ? 1 : this.config.lightScale, this.blend);
    if (this.hemisphere) {
      this.hemisphere.intensity = this.surfaceHemisphereIntensity * lightBlend;
      this.appliedHemisphereIntensity = this.hemisphere.intensity;
    }
    if (this.directional) {
      this.directional.intensity = this.surfaceDirectionalIntensity * lightBlend;
      this.appliedDirectionalIntensity = this.directional.intensity;
    }
    // The optical shader needs the world above for Snell's window, then applies
    // the water's absorption itself. Fog fallback hides the sky as before.
    const showSky = opticalMedium || this.blend < SKY_HIDE_THRESHOLD;
    if (this.skyMesh) this.skyMesh.visible = showSky && this.surfaceSkyVisible;
    if (this.cloudMaskMesh) this.cloudMaskMesh.visible = showSky && this.surfaceCloudVisible;

    const nearPlane = resolveWaterlineNearPlane({
      surfaceNearPlane: this.surfaceNearPlane,
      underwaterNearPlane: this.config.nearPlane,
      blend: this.blend,
      waterlineEnabled: this.waterlineNearState.enabled,
      surfaceHeight: this.waterlineNearState.surfaceHeight,
      eyeY: this.camera.position.y,
    });
    this.nearPlaneTightened = Math.abs(nearPlane - this.surfaceNearPlane) > 1e-6;
    if (Math.abs(this.camera.near - nearPlane) > 1e-6) {
      this.camera.near = nearPlane;
      this.camera.updateProjectionMatrix();
    }
  }

  update(timestamp) {
    const current = Number.isFinite(timestamp) ? timestamp : performance.now();
    const deltaSeconds = this.lastTimestamp === null
      ? 0
      : Math.min(MAX_DELTA_SECONDS, Math.max(0, (current - this.lastTimestamp) / 1000));
    this.lastTimestamp = current;
    if (this.blend > 0) this.adoptSurfaceWrites();
    const status = this.playerController.getStatus();
    const submerged = status.enabled && status.headSubmerged;
    if (this.blend === 0) this.captureSurfaceEnvironment();
    this.blend = advanceUnderwaterBlend(
      this.blend,
      submerged,
      deltaSeconds,
      this.config.transitionSeconds,
    );
    const causticsState = { blend: this.blend };
    causticsState.waterlineEnabled = Boolean(status.enabled && status.waterDepth > 0
      && Number.isFinite(status.waterSurfaceHeight));
    causticsState.waterKind = status.waterKind;
    if (status.headSubmerged || status.waterDepth > 0) {
      causticsState.surfaceHeight = status.waterSurfaceHeight;
    }
    this.waterlineNearState.enabled = causticsState.waterlineEnabled;
    this.waterlineNearState.surfaceHeight = Number.isFinite(status.waterSurfaceHeight)
      ? status.waterSurfaceHeight : null;
    this.causticsPostProcess?.update(causticsState);
    this.applyEnvironment();
    // Published for the surface view, which stands its land streaming down while
    // the camera is under: the water and the fog occlude all of it, and the cost
    // here is the rebuilding rather than the drawing.
    setUnderwaterBlend(this.blend);
    return this.blend;
  }

  getStatus() {
    return Object.freeze({
      blend: this.blend,
      active: this.blend > 0,
      submerged: this.playerController.getStatus().headSubmerged,
      projectedCaustics: this.causticsPostProcess?.getStatus() ?? null,
    });
  }

  restoreSurfaceEnvironment() {
    // Dry, the sky may have relit the scene since the last frame's snapshot (a teleport right after a new hour);
    // restoring that stale snapshot would pin the old sun and fog, and every later frame would re-capture them.
    if (this.blend === 0) this.captureSurfaceEnvironment();
    this.blend = 0;
    setUnderwaterBlend(0);
    this.causticsPostProcess?.update({ blend: 0 });
    this.scene.background = this.surfaceBackground;
    if (this.originalFogExists) {
      if (!this.scene.fog?.isFogExp2) {
        this.scene.fog = new THREE.FogExp2(this.surfaceFogColor, this.surfaceFogDensity);
      }
      this.scene.fog.color.copy(this.surfaceFogColor);
      this.scene.fog.density = this.surfaceFogDensity;
    } else {
      this.scene.fog = null;
    }
    if (this.hemisphere) this.hemisphere.intensity = this.surfaceHemisphereIntensity;
    if (this.directional) this.directional.intensity = this.surfaceDirectionalIntensity;
    if (this.skyMesh) this.skyMesh.visible = this.surfaceSkyVisible;
    if (this.cloudMaskMesh) this.cloudMaskMesh.visible = this.surfaceCloudVisible;
    this.nearPlaneTightened = false;
    this.waterlineNearState.enabled = false;
    this.waterlineNearState.surfaceHeight = null;
    if (Math.abs(this.camera.near - this.surfaceNearPlane) > 1e-6) {
      this.camera.near = this.surfaceNearPlane;
      this.camera.updateProjectionMatrix();
    }
  }

  dispose() {
    this.restoreSurfaceEnvironment();
    if (this.godRays && this.originalGodRaysRender) {
      this.godRays.render = this.originalGodRaysRender;
    }
    if (this.causticsPostProcess) {
      if (this.terrainView.render === this.causticsRenderHook) {
        this.terrainView.render = this.originalTerrainRender;
      }
      if (this.terrainView.prewarmPostProcessing === this.causticsPrewarmHook) {
        this.terrainView.prewarmPostProcessing = this.originalTerrainPrewarm;
      }
      this.causticsPostProcess.dispose();
      this.causticsPostProcess = null;
      this.causticsRenderHook = null;
      this.causticsPrewarmHook = null;
    }
    this.lastTimestamp = null;
  }
}
