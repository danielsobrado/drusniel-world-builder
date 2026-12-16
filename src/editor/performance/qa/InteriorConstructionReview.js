import construction from '../../../../config/interior-construction.yaml?compiled';
import joinery from '../../../../config/qa/marlne-joinery.yaml?compiled';
import { interiorConstruction } from '../../world/settlements/view/interior/InteriorConstruction.js';

const settings = { ...construction, timber: joinery.timber };

export function reviewConstruction(site) {
  return interiorConstruction(site, settings);
}
