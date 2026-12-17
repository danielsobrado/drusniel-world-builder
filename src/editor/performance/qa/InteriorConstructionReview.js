import construction from '../../../../config/interior-construction.yaml?compiled';
import nearby from '../../../../config/qa/interior-residency.yaml?compiled';
import bounce from '../../../../config/qa/interior-bounce.yaml?compiled';
import moods from '../../../../config/interior-moods.yaml?compiled';
import cells from '../../../../config/qa/interior-cells.yaml?compiled';
import joinery from '../../../../config/qa/marlne-joinery.yaml?compiled';
import { interiorConstruction } from '../../world/settlements/view/interior/InteriorConstruction.js';

const settings = { ...construction, timber: joinery.timber };

export function reviewConstruction(site) {
  return interiorConstruction(site, settings);
}

export async function streamedCells(bounced, realm, sunlight = false, indoor = false) {
  if (realm !== null && !Object.hasOwn(moods.moods.realms, realm)) throw new Error(`No interior mood for realm ${realm}`);
  const { InteriorCellStreamer } = await import('../../world/settlements/view/interior/InteriorCellStreamer.js');
  const streamer = new InteriorCellStreamer(cells, undefined, bounced ? { bounce: bounce.bounce, response: bounce.response, ...moods, realm, sunReturn: sunlight ? bounce.sunReturn : null } : null);
  if (bounced === 'nearby') streamer.refinement = await nearbyConstruction(true);
  if (indoor) {
    const { InteriorRenderBudget } = await import('../../world/settlements/view/interior/InteriorRenderBudget.js');
    streamer.budget = new InteriorRenderBudget(bounce.indoor);
  }
  return streamer;
}

export async function nearbyConstruction(lightOnly = false) {
  const { InteriorResidency } = await import('../../world/settlements/view/interior/InteriorResidency.js');
  return new InteriorResidency({ ...settings, ...nearby, lightOnly });
}
