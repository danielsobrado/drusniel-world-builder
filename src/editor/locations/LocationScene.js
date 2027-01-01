import { canSubmitSynchronousCompute } from '../../render/preparation/SynchronousComputeSubmission.js';
import { EntranceLight } from './EntranceLight.js';
import { entranceSources } from './EntranceVolume.js';
import { IndoorOptics, exteriorExits } from './IndoorOptics.js';
import * as THREE from 'three/webgpu';
import { generateLocation } from './LocationBuilder.js';
import { prepareLocationSurface } from './gen/LocationSurfacePreparation.js';
import { createFlameEmbers, createFlames, createHalos, createLightShaft, createParticles } from './LocationEffects.js';
import { createBreath, createEmitters } from './LocationEmitters.js';
import { LocationPostProcessing } from './LocationPostProcessing.js';
import { createSky } from './LocationSky.js';
import { indoorOpticsEnabled, locationLight } from './materials/LocationShading.js';
import { LocationMaterials } from './materials/LocationMaterials.js';
import { LocationDaylight } from './LocationDaylight.js';
import { LocationLightPool } from './LocationLightPool.js';
import { LocationDecorationAdmission } from './LocationDecorationAdmission.js';
import { LocationPortalGraph } from './gen/LocationPortalGraph.js';
import { LocationPortalVisibility } from './LocationPortalVisibility.js';
import { LocationResidents } from './residents/LocationResidents.js';
import { LocationStructureResidency } from './LocationStructureResidency.js';

/** Share of the gap to the target that the indoor/outdoor weather fade closes each frame. */
const WEATHER_EASE = 0.06;
/** The hour where the world keeps none. */
const NOON = 12;

/**
 * One prepared location: its own `THREE.Scene`, walkable ground and every GPU
 * resource it brought into existence. Nothing here touches the world scene, so
 * a failed `prepare` can be thrown away without the world noticing, and
 * `dispose` returns the renderer to exactly what it held before.
 */
export class LocationScene {
  /**
   * Builds a site, yielding between stages so the loading screen keeps painting.
   *
   * @param {object} options
   * @param {object} options.site a resolved site from the catalog
   * @param {{ bounds: object, generate: Function }} options.generator
   * @param {object} options.quality the active quality tier
   * @param {string} options.baseUrl
   * @param {THREE.WebGPURenderer} options.renderer
   * @param {THREE.Camera} options.camera for shader warm-up
   * @param {(stepId: string) => Promise<void>} options.progress marks a loading step and yields a frame
   * @param {number} [options.hour] the hour outside, by which people are up or abed
   * @param {?import('../people/PeopleLibrary.js').PeopleLibrary} [options.people] without it nobody is seen
   * @param {?import('../people/made/BodyShop.js').BodyShop} [options.bodies] makes better bodies for them
   */
  static async prepare({ site, resolveSite, generator, quality, baseUrl, renderer, camera, progress, hour = NOON, people = null, bodies = null, decorationBudget = null, structureBudget = null, atmosphericBudget = null, signal }) {
    const location = new LocationScene(site);
    const isIceSite = site.materials?.terrain?.kind === 'ice';
    const isStoneholdSite = Boolean(site.archetypeKey?.startsWith('stonehold') || site.id?.includes('stonehold'));
    const enableLocationPost = (isIceSite || isStoneholdSite) && quality.icePost !== false && Boolean(renderer?.backend);
    const softShaftDepth = isIceSite && quality.iceTransmission !== false;

    try {
      await progress('load-assets');
      location.materials = new LocationMaterials({ baseUrl, anisotropy: renderer.getMaxAnisotropy?.() ?? 8 });
      const siteWind = site.params?.snow?.wind ?? [0.6, 0.8];
      const cast = site.params?.people ? await people?.open() : null;

      await progress('build-geometry');
      signal?.throwIfAborted();
      const builder = generateLocation(site, generator);
      if (!builder.spawns.entry) throw new Error(`Location "${site.id}" generated no entry spawn.`);
      if (builder.exits.length === 0) throw new Error(`Location "${site.id}" generated no exit.`);

      const settings = site.entranceLight;
      const switches = new URLSearchParams(globalThis.location?.search);
      if (settings && !builder.grid.open && renderer.backend?.device && canSubmitSynchronousCompute(renderer)
        && switches.get('entranceLight') !== '0') {
        const exits = exteriorExits(builder.exits, site.links, resolveSite ?? (() => ({ lighting: {} })));
        const sources = entranceSources(exits, builder.grid, settings);
        if (sources.length) location.entrance = new EntranceLight(sources, settings);
      }
      const materials = await location.materials.create(site.materials, quality, {
        entrance: location.entrance,
        wetCoat: switches.get('wetRock') === '0' ? 0 : settings?.wetCoat ?? 0,
        usePostMrt: enableLocationPost,
        wind: siteWind,
        hasPeaks: Boolean(site.lighting?.sky?.peaks),
        daylight: Boolean(site.lighting?.daylight),
      });

      const structure = !builder.grid.open && !site.lighting.sky && !builder.reflectors.length ? structureBudget : null;
      const preparedSurface = structure?.generationEnabled || structure?.lightingEnabled
        ? await prepareLocationSurface(builder.grid, structure, { signal }) : null;
      await progress('bake-lighting');
      signal?.throwIfAborted();
      const crystalScale = quality.crystalScale ?? 1;
      const rawCrystalField = site.params?.crystalField ?? null;
      const crystalField = rawCrystalField && crystalScale > 0
        ? {
          maxClusters: Math.round((rawCrystalField.clusters ?? 0) * crystalScale),
          maxNeedles: Math.round((rawCrystalField.needles ?? 0) * crystalScale),
        }
        : null;
      const understoryScale = quality.understoryScale ?? 1;
      const rawUnderstory = site.params?.alpineUnderstory ?? null;
      const alpineUnderstory = rawUnderstory && understoryScale > 0
        ? {
          wind: siteWind,
          cobbles: Math.round((rawUnderstory.cobbles ?? 0) * understoryScale),
          iceShards: Math.round((rawUnderstory.iceShards ?? 0) * understoryScale),
          tundraSedge: Math.round((rawUnderstory.tundraSedge ?? 0) * understoryScale),
          tundraLichen: Math.round((rawUnderstory.tundraLichen ?? 0) * understoryScale),
        }
        : null;

      const buildOptions = {
        materials,
        entrance: location.entrance,
        absorption: site.lighting.absorption,
        bakeGain: site.lighting.bakeGain ?? 1,
        indirectBounce: site.lighting.indirectBounce ?? null,
        propShadows: site.lighting.propShadows ?? null,
        crystalField,
        alpineUnderstory,
        decorationBudget,
        structureBudget: structure,
        preparedSurface,
      };
      // Every place is lit in slices, whether or not its structures stream.
      const group = structureBudget?.lightingEnabled
        ? await builder.buildCooperatively(buildOptions, { signal, sliceMs: structureBudget.lightingSliceMs })
        : builder.build(buildOptions);
      location.scene.add(group);
      location.entrance?.submit(renderer);
      signal?.throwIfAborted();
      if (structure?.portalEnabled && !enableLocationPost && !materials.terrain?.ice
          && !materials.terrain.material.transparent && !materials.terrain.material.transmission
          && !materials.terrain.material.positionNode && !materials.terrain.material.vertexNode
          && !materials.terrain.material.displacementMap && !materials.terrain.material.wireframe) {
        const graph = LocationPortalGraph.build(builder.grid, structure);
        if (graph) location.portalVisibility = new LocationPortalVisibility(location.scene, graph, structure, builder.grid);
      }
      if (structure) location.structureResidency = new LocationStructureResidency(location.scene, renderer, structure, location.portalVisibility);
      if (decorationBudget) location.decorationAdmission = new LocationDecorationAdmission(location.scene, decorationBudget);
      location.lightPool = new LocationLightPool(builder.dynamicLights, {
        gain: site.lighting.dynamicGain ?? (site.lighting.indirectBounce ? 0.28 : 0.14),
      });
      if (builder.halos.length > 0) location.scene.add(createHalos(builder.halos));
      if (builder.flames.length > 0) {
        location.scene.add(createFlames(builder.flames));
        location.scene.add(createFlameEmbers(builder.flames, quality.particleScale));
      }
      for (const shaft of builder.shafts) {
        location.scene.add(createLightShaft({ ...shaft, softDepth: softShaftDepth }));
      }
      for (const profile of site.atmosphere.particles ?? []) {
        const anchor = profile.anchor ? builder.anchors[profile.anchor] : null;
        if (profile.anchor && !anchor) throw new Error(`Location "${site.id}" has no "${profile.anchor}" anchor for its particles.`);
        location.scene.add(createParticles({
          ...profile, count: Math.max(1, Math.round(profile.count * quality.particleScale)), anchorPoint: anchor,
        }));
      }
      for (const [kind, points] of Object.entries(builder.emitters)) {
        const profile = site.atmosphere.emitters?.[kind];
        if (!profile) throw new Error(`Location "${site.id}" sheds "${kind}" but its atmosphere profile has no such emitter.`);
        location.scene.add(createEmitters(profile, points, quality.particleScale));
      }
      if (site.atmosphere.breath) {
        location.breath = createBreath(site.atmosphere.breath);
        location.scene.add(location.breath.sprite);
      }
      if (site.lighting.sky) {
        location.sky = createSky(site.lighting.sky, { alpinePack: location.materials.alpinePack });
        location.scene.add(location.sky.group);
        if (site.lighting.daylight) {
          location.daylight = new LocationDaylight({
            lighting: site.lighting, bounceShares: builder.dayBake.bounceShares, scene: location.scene, sky: location.sky,
          });
        }
      }
      if (cast && builder.residents) {
        location.residents = new LocationResidents({ builder, lighting: site.lighting, people: cast, hour, rules: site.params.people, named: site.named ?? null });
        location.scene.add(location.residents.group);
        if (bodies) await location.residents.embody(bodies);
        signal?.throwIfAborted();
      }
      location.skyAbove = (point) => builder.skyAbove(point.x, point.y, point.z);
      location.nav = builder.nav;
      location.spawns = builder.spawns;
      location.exits = builder.exits;

      await progress('prepare-shaders');
      if (enableLocationPost) {
        location.postProcessing = new LocationPostProcessing({
          renderer,
          scene: location.scene,
          camera,
          exposure: location.baseExposure,
          enableSsr: isIceSite && quality.iceSsr !== false,
          enableAo: true,
          enableBloom: true,
          atmosphericBudget,
        });
      } else {
        await renderer.compileAsync(location.scene, camera);
      }
      signal?.throwIfAborted();
      return location;
    } catch (error) {
      location.dispose();
      throw error;
    }
  }

  constructor(site) {
    this.site = site;
    this.baseExposure = site.lighting.exposure ?? (site.materials?.terrain?.kind === 'ice' ? 1.15 : 1.12);
    if (site.indoorOptics && indoorOpticsEnabled) {
      this.optics = new IndoorOptics(site.indoorOptics, site.lighting);
    }
    this.scene = new THREE.Scene();
    this.scene.name = `location:${site.id}`;
    this.scene.background = new THREE.Color(site.lighting.background);
    this.scene.fog = new THREE.FogExp2(site.lighting.fog.color, site.lighting.fog.density);
    this.materials = null;
    this.lightPool = null;
    this.lightingActive = false;
    this.lampRight = new THREE.Vector3();
    this.postProcessing = null;
    this.sky = null;
    /** The hour's light, where the place follows the world's. */
    this.daylight = null;
    this.residents = null;
    this.lastSeconds = 0;
    this.breath = null;
    this.clockStartMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    this.skyAbove = () => false;
    this.nav = null;
    this.spawns = {};
    this.exits = [];
    this.disposed = false;
  }

  /** Points the shared lighting uniforms at this location's profile. */
  applyLighting(position) {
    const { ambientUp, ambientDown, carried } = this.site.lighting;
    locationLight.ambientUp.value.set(ambientUp);
    locationLight.ambientDown.value.set(ambientDown);
    locationLight.carriedColor.value.set(carried.color).multiplyScalar(carried.intensity);
    locationLight.carriedRange.value = carried.range;
    locationLight.scatter.value = 0;
    locationLight.emitterRadius.value = this.optics?.profile.emitterRadius ?? 0;
    locationLight.outdoors.value = Number(this.skyAbove(position));
    this.lightingActive = true;
  }

  /**
   * The carried lamp sits just below the eye so it lights what is looked at without flattening it.
   * @param {THREE.Camera} camera
   * @param {?{ hour: number, look: object, noon: object }} [outside] the world's sky (SkyClock)
   */
  update(camera, outside = null) {
    this.portalVisibility?.update(camera);
    this.structureResidency?.update(camera);
    this.decorationAdmission?.update(camera.position);
    // Compilation can overlap a different active location. Only the drawing scene owns the uniforms.
    if (!this.lightingActive) this.applyLighting(camera.position);
    this.daylight?.apply(outside);
    this.entrance?.update(outside);
    const offset = this.site.lighting.carried.sideOffset ?? 0;
    const lamp = locationLight.carriedPosition.value.copy(camera.position);
    if (offset) lamp.addScaledVector(this.lampRight.set(1, 0, 0).applyQuaternion(camera.quaternion), offset);
    lamp.y -= 0.35;
    const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const seconds = (nowMs - this.clockStartMs) * 0.001;
    this.residents?.update(seconds - this.lastSeconds, outside?.hour ?? NOON, this.daylight?.weights, camera);
    this.lastSeconds = seconds;
    this.lightPool?.update(camera.position, seconds);
    this.breath?.update(camera, seconds);
    this.sky?.follow(camera);
    // Eased, so snowfall thins out over a few steps through a doorway instead of switching off.
    const outdoors = locationLight.outdoors;
    const open = this.skyAbove(camera.position);
    if (this.optics) {
      this.optics.update(nowMs, camera.position, open);
      outdoors.value = this.optics.outdoors;
      locationLight.scatter.value = this.optics.scatter;
      if (this.postProcessing) this.postProcessing.settings.toneMapping.exposure = this.baseExposure * this.optics.scale;
    } else {
      outdoors.value += (Number(open) - outdoors.value) * WEATHER_EASE;
    }
  }

  /** The exit within reach of a foot position, or null. */
  exitNear(x, y, z) {
    for (const exit of this.exits) {
      if (Math.abs(y - exit.y) < 3 && Math.hypot(x - exit.x, z - exit.z) <= exit.radius) return exit;
    }
    return null;
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.postProcessing?.dispose();
    this.postProcessing = null;
    this.lightPool?.dispose();
    this.entrance?.dispose();
    this.residents?.dispose();
    this.residents = null;
    this.structureResidency?.dispose();
    this.structureResidency = null;
    this.portalVisibility?.dispose();
    this.portalVisibility = null;
    const owned = new Set();
    this.scene.traverse((object) => {
      if (object.isInstancedMesh) object.dispose();
      object.geometry?.dispose();
      if (object.material) owned.add(object.material);
    });
    for (const material of owned) material.dispose();
    this.materials?.dispose();
    this.decorationAdmission?.dispose();
    this.decorationAdmission = null;
    this.scene.clear();
  }
}
