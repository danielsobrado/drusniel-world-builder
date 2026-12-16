import { tavernStudy } from './TavernStudies.js';
import control from '../../../../../docs/plans/interior-hybrid-gi/fixtures/marlne.json';
import settings from '../../../../../config/qa/marlne-tavern.yaml?compiled';
import walk from '../../../../../config/qa/marlne-walk.yaml?compiled';
import { setReviewLighting } from '../ReviewLighting.js';
import { staticLightingComponents, stepLightingSettle } from '../WorldVisualLighting.js';
import { loadSettlementApproach } from '../SettlementApproachFixture.js';
import { createTavernReview } from './TavernFixture.js';
import { tavernRoute, TavernWalk } from './TavernWalk.js';

export async function prepareTavernWalk(deps, variant) {
  const { terrainView } = deps;
  const route = tavernRoute(control, settings, variant);
  const study = tavernStudy(['surfaces', 'joinery', 'frame'].includes(variant) ? variant : null);
  const state = (study || variant === 'store') ? 'open' : variant;
  const review = state === 'control' ? null : createTavernReview(control, settings, state, study);
  const { settlementFixture } = await loadSettlementApproach({ ...deps, burgId: route.burgId }, review);
  const lighting = { preset: control.skies[0].preset, hour: 12, weather: 'off' };
  await setReviewLighting(deps, lighting);
  const environment = deps.config.stylizedSurface.sky.environment;
  if (environment?.url && environment.enabled !== false && !terrainView.scene.environment) {
    throw new Error('Missing configured environment for the tavern walk');
  }
  const { approach } = route;
  const spawn = terrainView.floatingOrigin.toRender(approach.x, approach.z);
  let currentSite, shell, cup, threshold;
  const { index } = control.rooms.find(room => room.building.kind === 'tavern');
  return {
    spawn, yawDegrees: approach.yaw * 180 / Math.PI, pitchDegrees: approach.pitch * 180 / Math.PI,
    settlementFixture: { map: settlementFixture.map, name: settlementFixture.name, burgId: route.burgId,
      canonicalX: approach.x, canonicalZ: approach.z, variant, index,
      path: route.path, walk, study, fov: approach.fov, lighting },
    indoorWalk: {
      create: () => new TavernWalk(route, walk),
      lightingStable: state => stepLightingSettle(state, staticLightingComponents(deps)) >= 60,
      lightingStatus: () => ({
        environment: Boolean(terrainView.scene.environment), intensity: terrainView.scene.environmentIntensity,
        exposure: terrainView.renderer.toneMappingExposure, sky: { ...deps.skyLooks.current },
      }),
      ready() {
        const site = terrainView.settlementView?.sites.get(route.burgId);
        if (!terrainView.settlementView?.enabled || !site?.pavingReady || !site.props?.surface?.color || !site.paving.visible) return false;
        if (state === 'control') return !site.review && site.plan.buildings[index]?.kind === 'tavern';
        if (site !== currentSite) {
          currentSite = site;
          shell = site.paving.children.find(m => m.userData.reviewShell);
          threshold = site.interiorMeshes.find(m => m.userData.interiorKey === 'wet');
          cup = site.interiorMeshes.find(m => m.userData.interiorKey === 'polished');
        }
        return site.review?.index === index && site.review.study === study
          && shell?.visible === true && cup?.visible === true && threshold?.visible === true;
      },
    },
  };
}
