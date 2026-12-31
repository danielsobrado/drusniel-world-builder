import { frame } from '../../config/FrameArchitecture.js';
import { SurfaceExitStage } from './SurfaceExitStage.js';
import { SettlementSamplingPreparation } from '../world/settlements/SettlementSamplingPreparation.js';
import locationsSource from '../../../config/instanced-locations.yaml?compiled';
import mineTimberSource from '../../../config/mine-timber.yaml?compiled';
import { resolveAssetUrl } from '../assets/assetUrl.js';
import { TownInteractionPrompt } from '../towns/TownInteractionPrompt.js';
import { setDefaultMineTimberConfig } from './gen/mineTimberConfig.js';
import { LOCATION_GENERATORS } from './generators/index.js';
import { resolveLocationCatalog } from './LocationCatalog.js';
import { LocationSurfaceResidency } from './LocationSurfaceResidency.js';
import { LocationRuntime } from './LocationRuntime.js';
import { SettlementEntrances } from './SettlementEntrances.js';
import { TownNeeds } from './TownNeeds.js';
import { LocationDevMenu } from './ui/LocationDevMenu.js';

/**
 * Wires instanced locations into the editor: the catalog from YAML, the
 * transition runtime, the ways down from towns, the interact prompt and key, and
 * the development menu of showcase sites.
 *
 * @returns {{ runtime: LocationRuntime, handleKey(event: KeyboardEvent): boolean, dispose(): void }}
 */
/** Whether a session that resumes inside a location loads the surface behind it (transitionPolicy.backgroundSurfaceLoad). */
export function loadsSurfaceBehind(search = '') {
  const asked = new URLSearchParams(search).get('surfaceLoad');
  return asked === null ? locationsSource.instancedLocations.transitionPolicy.backgroundSurfaceLoad === true : asked === '1';
}

export function createLocationRuntime({
  renderer, loading, playerController, viewModeController, cameraCutCoordinator, floatingOrigin, walkMode, baseUrl,
  decorationBudget = null, structureBudget = null,
  atmosphericBudget = null, surface = null, surfaceBudget = null, readSettlementView = () => null, readSky = () => null, people = null, bodies = null, simulated = () => ({}),
  abandonWorldEntry = () => {},
  search = window.location.search, storage = window.localStorage,
}) {
  setDefaultMineTimberConfig(mineTimberSource);
  const catalog = resolveLocationCatalog(structuredClone(locationsSource), {
    generatorKeys: Object.keys(LOCATION_GENERATORS),
    quality: new URLSearchParams(search).get('locationQuality'),
  });
  const prompt = new TownInteractionPrompt();
  const surfaceResidency = surface && surfaceBudget?.surfaceReclamationEnabled
    ? new LocationSurfaceResidency(surface, renderer, surfaceBudget) : null;
  const runtime = new LocationRuntime({
    entrances: new SettlementEntrances(catalog.entrances, readSettlementView),
    townNeeds: new TownNeeds({ url: resolveAssetUrl(baseUrl, catalog.policy.townNeeds) }),
    readSky, people, bodies, simulated, abandonWorldEntry, catalog, generators: LOCATION_GENERATORS, renderer, loading, playerController, viewModeController,
    cameraCutCoordinator, floatingOrigin, prompt, baseUrl, walkMode, storage, decorationBudget, structureBudget, atmosphericBudget, surfaceResidency,
  });
  if (surface?.terrainView && frame.stagedExit && !loadsSurfaceBehind(search)
      && new URLSearchParams(search).get('surfaceLoad') !== '0') {
    runtime.exitStage = new SurfaceExitStage(surface.terrainView, store => new SettlementSamplingPreparation(store));
  }
  const menu = new LocationDevMenu({
    sites: catalog.showcaseSites().map((site) => ({ id: site.id, title: site.title, subtitle: site.subtitle })),
    onEnter: (siteId) => runtime.enter(siteId),
    onExit: () => runtime.exit(),
    getActiveSiteId: () => runtime.activeSiteId,
    toggleCode: catalog.policy.devMenuCode,
  });
  return {
    runtime,
    /** For `attachCaptureHotkey`, before the player controller; returns true when a key was claimed. */
    handleKey: (event) => menu.handleKey(event) || runtime.handleKey(event),
    dispose() {
      menu.dispose();
      prompt.dispose();
      runtime.dispose();
    },
  };
}
