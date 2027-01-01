import { CylinderGeometry, Mesh, MeshStandardNodeMaterial, Color } from 'three/webgpu';
import { mix, sin, smoothstep, uv, vec3 } from 'three/tsl';
import settings from '../../../config/held-light.yaml?compiled';
import { flamePulse } from './FlamePulse.js';

function section(parent, top, bottom, height, y, colour, roughness, metalness = 0) {
  const material = new MeshStandardNodeMaterial({ color: colour, roughness, metalness });
  const mesh = new Mesh(new CylinderGeometry(top, bottom, height, settings.segments), material);
  mesh.position.y = y;
  parent.add(mesh);
  return material;
}

export function torchBody(root) {
  const { radius, shaft, flame, wood, wrap, turns, binding } = settings;
  const neck = shaft * 0.75;
  const handle = section(root, radius, radius * 0.75, shaft, shaft / 4, wood, 0.84);
  const angle = uv().x.mul(Math.PI * 2);
  const y = uv().y;
  const grain = sin(angle.mul(11).add(sin(y.mul(7)))).mul(0.12)
    .add(sin(angle.mul(37).add(sin(angle.mul(4).add(y.mul(9))))).mul(0.07)).add(1);
  const timber = vec3(...new Color(wood).toArray()).mul(grain);
  handle.colorNode = timber;
  handle.emissiveNode = timber.mul(y.pow(4).mul(0.7).add(0.09)).mul(flamePulse(settings.volume));

  const cloth = section(root, radius * 2, radius, flame, neck, wrap, 0.96);
  const coil = sin(y.mul(turns * Math.PI * 2).add(angle).add(sin(angle.mul(3)).mul(0.35)));
  const groove = smoothstep(0.55, 0.98, coil);
  cloth.colorNode = vec3(...new Color(wrap).toArray()).mul(mix(1, 0.24, groove));
  cloth.emissiveNode = vec3(2.1, 0.32, 0.032).mul(smoothstep(0.35, 1, y))
    .mul(groove.mul(0.8).add(0.2)).mul(flamePulse(settings.volume));
  section(root, radius * 1.22, radius * 1.1, radius, neck - flame * 0.45, binding, 0.49, 0.74);
}
