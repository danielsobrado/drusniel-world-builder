import { meadowCardBoundsPadding } from './MeadowPageBounds.js';
import { FOG_TRANSMITTANCE, quantizedCardReach } from './cardVisibilityReach.js';

/**
 * FogExp2 uses view depth. The shortest depth at a given range occurs on the
 * longest corner ray. Include asymmetric projections and the whole card width.
 */
export function cardFogTransmittance(camera, density, range) {
  const p = camera?.projectionMatrix?.elements;
  if (!camera?.isPerspectiveCamera || camera.isArrayCamera || !p || p[11] !== -1 || p[15] !== 0
    || p[1] !== 0 || p[4] !== 0 || p[12] !== 0 || p[13] !== 0 || !(p[0] > 0 && p[5] > 0)
    || !(density > 0 && range > 0) || !Number.isFinite(density * range)) return 1;
  const ray = Math.hypot(1, (1 + Math.abs(p[8])) / p[0], (1 + Math.abs(p[9])) / p[5]);
  if (!Number.isFinite(ray)) return 1;
  return Math.exp(-((density * range / ray) ** 2));
}

/** Only the sky's own fog can certify the band. Additional aerial extinction is ignored. */
export function skyCardFogSource(view, skyFog) {
  return camera => {
    const { scene, interiorCells } = view.terrainView;
    const field = view.meadowGrass;
    const haze = view.skyView?.sunHazeFog;
    const controller = view.cardVisibility.reach;
    const restoreNow = controller.reason === 'fog' || (controller.factor < 1 && controller.reason === 'none');
    if (!skyFog?.isFogExp2 || scene.fog !== skyFog || scene.overrideMaterial || interiorCells?.budget?.active
      || !field?.cards || !field.cardMaterial?.fog || (scene.fogNode ?? null) !== (haze?.node ?? null)
      || (haze && (haze.skyFog !== skyFog || !(haze.aerialScale.value >= 0)))) return { restoreNow };
    const density = haze ? Math.min(haze.density.value, skyFog.density) : skyFog.density;
    const fadeIn = field.uniforms.cardFadeIn.value.y;
    const { distance } = quantizedCardReach({
      base: field.baseCardDistance, factor: controller.cards().fog, fadeIn, tileSize: field.cards.tileSize,
    });
    const firstChange = Math.max(fadeIn, distance - (field.baseFarFade.y - field.baseFarFade.x));
    const range = firstChange - meadowCardBoundsPadding(field.uniforms);
    const fogTransmittance = cardFogTransmittance(camera, density, range);
    return { fogTransmittance, restoreNow: restoreNow && fogTransmittance > FOG_TRANSMITTANCE };
  };
}
