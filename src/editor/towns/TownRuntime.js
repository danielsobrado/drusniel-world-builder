import { biomeCharacter } from '../biomes/BiomeLooks.js';
import { townCollisionSource } from '../collision/providers/TownCollisionSource.js';
import { PerfCounters } from '../performance/qa/PerfCounters.js';
import { setTimedFadeTime } from '../stylized/lod/timedFade.js';
import { TownDoorController } from './TownDoors.js';
import { TownInteractionPrompt } from './TownInteractionPrompt.js';
import { TownInteriorAtmosphere } from './TownInteriorAtmosphere.js';
import { createTownGlassMaterial } from './TownGlassMaterial.js';
import { TownKitAssets } from './TownKitAssets.js';
import { createTownKitMaterial, townKitShared } from './TownKitMaterial.js';
import { TownMaterialPalette } from './TownMaterialPalette.js';
import { TownRealismSource } from './TownRealismSource.js';
import { TownStreamer } from './TownStreamer.js';

export const TOWN_INTERACT_CODE = 'KeyE';
/**
 * Composition root for playable towns: streaming, doors, interiors.
 *
 * @param {object} options
 * @param {object} options.terrainView scene, floating origin, god rays
 * @param {() => object|null} options.getGenerator the active world generator
 * @param {number} options.tileSize
 * @param {string} options.baseUrl
 * @param {() => {x:number,z:number}|null} options.getFocusCanonical what the view looks at
 * @param {() => {x:number,y:number,z:number}|null} options.getWalkerCanonical the walking
 *   player's feet, or null while not walking
 * @param {() => boolean} [options.canInteract] whether door prompts and input are active
 * @param {() => number} [options.duskProvider] continuous evening blend, 0 to 1
 * @param {(x:number, z:number, height:number, tileId:number|null) => number} [options.sampleSnow]
 *   ground snow 0..1 at a canonical point, matching the terrain's snow
 */
export function createTownRuntime({
  terrainView,
  getGenerator,
  tileSize,
  baseUrl,
  getFocusCanonical,
  getWalkerCanonical,
  getCameraCanonical = null,
  canInteract = () => true,
  duskProvider = () => 0,
  sampleSnow = null,
}) {
  const assets = new TownKitAssets({ baseUrl });
  // P2 surface detail (visual realism profile); null when the profile turns it off.
  const realism = TownRealismSource.fromTerrainView(terrainView, baseUrl);
  const palette = new TownMaterialPalette(assets, {
    createKit: createTownKitMaterial,
    createGlass: createTownGlassMaterial,
  }, { realism: () => realism?.context() ?? null });
  const regional = terrainView.stylizedConfig?.enhancements;
  const decorationSettings = regional?.townDecorationAdmission ? regional.townDecorationBudget : null;
  const streamer = new TownStreamer({
    scene: terrainView.scene,
    getGenerator,
    getWorldStore: () => terrainView.worldStore,
    getWorldPartition: () => terrainView.worldPartition,
    tileSize,
    floatingOrigin: terrainView.floatingOrigin,
    assets,
    palette,
    collisionSource: townCollisionSource,
    sampleSnow,
    characterOfBiome: (biome) => biomeCharacter(terrainView.stylizedConfig?.biomeLooks, 'building', biome),
    getDrawPreparation: () => terrainView.drawPreparation,
    decorationSettings,
    renderer: terrainView.renderer,
    directInstanceUploads: regional?.initialInstanceUploadSlicing === true || regional?.slicedInstancePublication === true,
  });
  const doors = new TownDoorController({ streamer, collisionSource: townCollisionSource });
  const atmosphere = new TownInteriorAtmosphere({
    scene: terrainView.scene,
    godRays: terrainView.godRays,
    streamer,
    floatingOrigin: terrainView.floatingOrigin,
  });
  const prompt = new TownInteractionPrompt();
  let lastTimestamp = null;
  let walker = null;
  let idleSince = null;
  const idleMs = regional?.regionalResourceBudget ? regional.regionalBudget.idleMs : Infinity;

  return {
    streamer,
    doors,
    /** P2 realism planes: ready, reasons for any fallback, resident bytes. */
    get realismStatus() {
      return realism?.status ?? { ready: false, reasons: ['surfaceDetail:off'], residentBytes: 0 };
    },
    /** Live town shading knobs (albedo lift, saturation, crevice depth, relief) for tuning. */
    shading: townKitShared,
    getPreparationStatus() {
      const { pending, errors } = streamer.getPreparationStatus();
      if (assets.failed) errors.push(String(assets.failed.message ?? assets.failed));
      return { ready: pending === 0 && errors.length === 0, pending,
        resident: streamer.towns.size, instances: streamer.stats.instances, errors };
    },
    update(timestamp, budget = null) {
      const delta = lastTimestamp === null ? 0 : (timestamp - lastTimestamp) / 1000;
      lastTimestamp = timestamp;
      setTimedFadeTime(timestamp);
      townKitShared.dusk.value = duskProvider();
      if (decorationSettings) walker = getWalkerCanonical();
      streamer.update(timestamp, getFocusCanonical(), budget, decorationSettings ? [getCameraCanonical?.(), walker] : []);
      // Approach: a town is pending or resident.
      if (realism && (streamer.towns.size || streamer.pending.size)) realism.request();
      if (streamer.towns.size || streamer.pending.size || streamer.buildJob || !assets.ready) idleSince = null;
      else {
        idleSince ??= timestamp;
        if (timestamp - idleSince >= idleMs && !budget?.shouldYield?.()) {
          palette.dispose();
          assets.releaseResident();
          realism?.release();
          idleSince = null;
          PerfCounters.inc('regionalTownKitEvictions');
        }
      }
      if (!decorationSettings) walker = getWalkerCanonical();
      const focused = doors.focus(canInteract() ? walker : null);
      prompt.show(focused ? (doors.isOpen(focused) ? 'Close door' : 'Open door') : '');
      doors.update(Math.min(delta, 0.1));
      atmosphere.update(walker, townKitShared.dusk.value, delta);
      PerfCounters.set('townsResident', streamer.stats.resident);
      PerfCounters.set('townInstances', streamer.stats.instances);
    },
    rebase() {
      streamer.rebase();
    },
    /** Capture-phase key handler; returns true when it consumed the key. */
    handleKey(event) {
      if (event.code !== TOWN_INTERACT_CODE || event.repeat || !walker || !canInteract()) return false;
      return doors.toggle();
    },
    dispose() {
      prompt.dispose();
      atmosphere.dispose();
      streamer.dispose();
      palette.dispose();
      realism?.release();
      assets.dispose();
    },
  };
}
