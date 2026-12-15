import { Color, Euler, Matrix4, Vector3 } from 'three/webgpu';
import { skyAmbientColor } from '../../../src/editor/stylized/sky/skyAmbient.js';
import { tavernCameras } from '../../../src/editor/performance/qa/tavern/TavernCameras.js';
import { HOUSE_SHELL } from '../../../src/editor/world/settlements/view/SettlementInteriorGeometry.js';

// Blender and Three cameras both look down local -Z. Rotate the world, not the lens.
const basis = new Matrix4().makeRotationX(Math.PI / 2);
const radians = degrees => degrees * Math.PI / 180;

export function referenceCameras(control, settings, building) {
  const centre = control.town.centre;
  const poses = tavernCameras(control, settings);
  return Object.fromEntries(Object.entries(poses).map(([name, p]) => {
    const matrix = new Matrix4().makeRotationFromEuler(new Euler(p.pitch, p.yaw, 0, 'YXZ'));
    matrix.setPosition(p.x - centre.x - building.x, p.heightAboveGround, p.z - centre.z + building.z);
    return [name, { fov: p.fov, matrix: matrix.premultiply(basis).toArray() }];
  }));
}

export function referenceLights(room, sky) {
  const { look, exposure } = sky;
  const el = radians(look.sunElevation), az = radians(look.sunAzimuth);
  const direction = [Math.cos(el) * Math.sin(az), Math.cos(el) * Math.cos(az), Math.sin(el)];
  const sun = { direction, color: new Color(look.directionalColor).toArray(), energy: look.directionalIntensity };
  const ambient = skyAmbientColor(look).multiplyScalar(look.ambientIntensity / Math.PI).toArray();
  const sources = room.lights.filter(source => !source.sky).map(({ at: [x, y, z], color, strength, radius }) => {
    const pos = new Vector3(x, y + HOUSE_SHELL.floorOffset, -z).applyAxisAngle(new Vector3(0, 1, 0), -room.building.yaw);
    return { position: pos.applyMatrix4(basis).toArray(), color, strength, radius };
  });
  return { sun, ambient, sources, exposure };
}

export function referenceMesh(mesh, origin, config) {
  mesh.updateMatrixWorld();
  const { geometry, material, userData } = mesh;
  const key = userData.interiorKey;
  const role = key ?? material.userData.workshopSlot;
  const map = material.map?.name || ({ wood: 'timber', plaster: 'plaster', stone: 'stone', props: 'props' })[key];
  const roughness = material.roughness ?? config.roughness[role];
  const metalness = material.metalness ?? 0;
  const { position, normal, uv, color } = geometry.attributes;
  const matrix = new Matrix4().makeTranslation(-origin.x, -origin.pad, origin.z)
    .multiply(mesh.matrixWorld).premultiply(basis);
  const indices = geometry.index ? Array.from(geometry.index.array) : Array.from({ length: position.count }, (_, i) => i);
  const point = new Vector3(), tint = new Vector3();
  const positions = [], normals = [], uvs = [], colors = [];
  const base = material.color ?? new Color();
  for (let i = 0; i < position.count; i++) {
    point.fromBufferAttribute(position, i).applyMatrix4(matrix).toArray(positions, 3 * i);
    point.fromBufferAttribute(normal, i).transformDirection(matrix).toArray(normals, 3 * i);
    if (uv) uvs.push(uv.getX(i), map === 'props' ? 1 - uv.getY(i) : uv.getY(i));
    tint.set(1, 1, 1);
    if (color && key !== 'polished' && key !== 'wet') tint.fromBufferAttribute(color, i);
    colors.push(tint.x * base.r, tint.y * base.g, tint.z * base.b, 1);
  }
  if (!role || indices.length % 3 || indices.some(i => i >= position.count)
    || [positions, normals, uvs, colors].some(a => !a.every(Number.isFinite))) throw new Error('Invalid mesh ' + role);
  return { role, map, roughness, metalness, positions, normals, uvs, colors, indices };
}
