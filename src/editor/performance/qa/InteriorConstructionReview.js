import construction from '../../../../config/interior-construction.yaml?compiled';
import nearby from '../../../../config/qa/interior-residency.yaml?compiled';
import joinery from '../../../../config/qa/marlne-joinery.yaml?compiled';
import { interiorConstruction } from '../../world/settlements/view/interior/InteriorConstruction.js';

const settings = { ...construction, timber: joinery.timber };

export function reviewConstruction(site) {
  return interiorConstruction(site, settings);
}

export async function nearbyConstruction() {
  const { InteriorResidency } = await import('../../world/settlements/view/interior/InteriorResidency.js');
  return new InteriorResidency({ ...settings, ...nearby });
}
