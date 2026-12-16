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

export async function streamedCells(bounced, realm) {
  if (realm !== null && !Object.hasOwn(moods.moods.realms, realm)) throw new Error(`No interior mood for realm ${realm}`);
  const { InteriorCellStreamer } = await import('../../world/settlements/view/interior/InteriorCellStreamer.js');
  return new InteriorCellStreamer(cells, undefined, bounced ? { ...bounce, ...moods, realm } : null);
}

export async function nearbyConstruction() {
  const { InteriorResidency } = await import('../../world/settlements/view/interior/InteriorResidency.js');
  return new InteriorResidency({ ...settings, ...nearby });
}
