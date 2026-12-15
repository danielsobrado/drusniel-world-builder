import surfaces from '../../../../../config/qa/marlne-surfaces.yaml?compiled';
import joinery from '../../../../../config/qa/marlne-joinery.yaml?compiled';

export function tavernStudy(name) {
  if (name === null) return null;
  if (name === 'surfaces') return surfaces;
  if (name === 'joinery') return { ...surfaces, timber: joinery.timber, views: { ...surfaces.views, ...joinery.views } };
  throw new Error('Unknown tavern study');
}
