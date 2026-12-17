import { valueNoise3 } from '../../../locations/gen/noise.js';
import { extractSurface } from '../../../locations/gen/SurfaceNets.js';
import { GrownMesh, polar, scaled } from '../grown/GrownMesh.js';
import { denForm, denGrid } from './denForm.js';
import { LAIR_PALETTE as P } from './lairPalette.js';

const FINE = 0.4, COARSE = 0.85, BONES = 9;

/** The rock of a den, dark where no sky reaches. Moss and snow are coats of the town's stone and no business of its colour. */
function layRock(mesh, variant) {
  const { positions, normals, indices } = extractSurface(denGrid(variant, mesh.fine ? FINE : COARSE)), { chamber } = denForm(variant);
  mesh.use('stone');
  const point = (array, index) => [array[index * 3], array[index * 3 + 1], array[index * 3 + 2]];
  for (let at = 0; at < indices.length; at += 3) {
    const corners = [0, 1, 2].map((corner) => indices[at + corner]), faces = corners.map((index) => point(normals, index));
    // Each triangle takes its texture from the side it faces most.
    const sum = [0, 1, 2].map((axis) => Math.abs(faces[0][axis] + faces[1][axis] + faces[2][axis])), axis = sum.indexOf(Math.max(...sum)), [u, v] = [[2, 1], [0, 2], [0, 1]][axis];
    corners.forEach((index, corner) => {
      const [x, y, z] = point(positions, index), normal = faces[corner], stain = valueNoise3(x * 0.7, y * 1.6, z * 0.7, 23), grain = valueNoise3(x * 3, y * 3, z * 3, 5);
      const inside = Math.max(0, Math.min(1, (1 - Math.hypot(x - chamber.x, z - chamber.z) / 4.4) * 2.4)) * (y < 3 && (x - chamber.x) * normal[0] + (z - chamber.z) * normal[2] - Math.max(0, normal[1]) * 4 < 0.4 ? 1 : 0);
      const tone = (0.62 + stain * 0.5 + grain * 0.22) * (y < 0.5 ? 0.75 : 1);
      mesh.slot.indices.push(mesh.vertex([x, y, z], normal, [[x, y, z][u], [x, y, z][v]], P.rock.map((value, channel) => (value + (P.cave[channel] - value) * inside) * tone)));
    });
  }
}

/** What the beasts have left: bones, and a bed of trodden litter. */
function strewBones(mesh, { chamber }) {
  const { random } = mesh;
  mesh.use('wood');
  for (let index = 0; index < BONES; index += 1) {
    const [x, , z] = polar(random() * 6.28, 0.5 + random() * 1.5, 0), turn = random() * 6.28, long = 0.12 + random() * 0.2, [dx, , dz] = polar(turn, long, 0), y = 0.05 + random() * 0.03;
    mesh.limb([[chamber.x + x, y, chamber.z + z], [chamber.x + x + dx, y + 0.02, chamber.z + z + dz]], [0.03, 0.022], { sides: 5, steps: 1, color: mesh.shade(P.bone, 0.3) });
  }
  for (let index = 0; index < 12; index += 1) {
    const [x, , z] = polar(random() * 6.28, random() * 0.9, 0), [dx, , dz] = polar(random() * 6.28, 0.3 + random() * 0.4, 0);
    mesh.limb([[chamber.x + x - dx, 0.04, chamber.z + z - dz], [chamber.x + x, 0.1 + random() * 0.06, chamber.z + z], [chamber.x + x + dx, 0.04, chamber.z + z + dz]], [0.02, 0.05, 0.02], { sides: 4, steps: 1, color: mesh.shade(scaled(P.pole, 0.5), 0.3) });
  }
}

/** One den as packed mesh parts. */
export function raiseDen({ form, seed }, fine) {
  const mesh = new GrownMesh({ seed, fine });
  layRock(mesh, form);
  if (fine) strewBones(mesh, denForm(form));
  return mesh.parts();
}
