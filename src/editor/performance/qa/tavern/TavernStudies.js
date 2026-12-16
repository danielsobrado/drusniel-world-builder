import surfaces from '../../../../../config/qa/marlne-surfaces.yaml?compiled';
import construction from '../../../../../config/interior-construction.yaml?compiled';
import framing from '../../../../../config/qa/marlne-frame.yaml?compiled';
import joinery from '../../../../../config/qa/marlne-joinery.yaml?compiled';

export function tavernStudy(name) {
  if (name === null) return null;
  if (name === 'surfaces') return surfaces;
  if (name === 'joinery') return { ...surfaces, timber: joinery.timber, views: { ...surfaces.views, ...joinery.views } };
  if (name === 'frame') return { ...surfaces, timber: joinery.timber, frame: { ...construction.frame, ...framing.frame },
    views: { ...surfaces.views, ...joinery.views, ...framing.views } };
  throw new Error('Unknown tavern study');
}
