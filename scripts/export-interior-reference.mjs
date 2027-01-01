import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import yaml from 'js-yaml';
import { Mesh, MeshStandardMaterial, PlaneGeometry, Texture } from 'three/webgpu';
import { createTavernReview } from '../src/editor/performance/qa/tavern/TavernFixture.js';
import { tavernLayout } from '../src/editor/performance/qa/tavern/TavernLayout.js';
import { createProceduralWorkshopComponentParts } from '../src/editor/workshop/ProceduralWorkshopComponentParts.js';
import { withWorkshopSurfaceOverrides } from '../src/editor/workshop/ProceduralWorkshopSurfaceOverrides.js';
import { buildingRecipe, generatedHouseArchitecture } from '../src/editor/world/settlements/SettlementBuildingCatalog.js';
import { readProps } from './lib/interior-review/baseline.mjs';
import { referenceCameras, referenceLights, referenceMesh } from './lib/interior-review/reference.mjs';
import { reviewWorld } from './lib/interior-review/world.mjs';

const dir = 'tmp/interior-review/cycles';
const hash = data => createHash('sha256').update(data).digest('hex');
const control = JSON.parse(readFileSync('docs/plans/interior-hybrid-gi/fixtures/marlne.json'));
const settings = yaml.load(readFileSync('config/qa/marlne-tavern.yaml', 'utf8'));
const config = yaml.load(readFileSync('config/qa/marlne-reference.yaml', 'utf8'));
for (const [file, digest] of Object.entries(control.sha256)) {
  const data = /\.(json|yaml)$/.test(file) ? readFileSync(file, 'utf8').replaceAll('\r\n', '\n') : readFileSync(file);
  if (hash(data) !== digest) throw new Error('Review input changed: ' + file);
}

const { plan, settlement, town, getHeight } = reviewWorld();
const review = createTavernReview(control, settings, config.store)({ settlement }, plan);
const building = plan.buildings[review.index];
const room = tavernLayout(building, settings, config.store);
const sky = control.skies.find(s => s.preset === config.sky.preset && s.cover === config.sky.cover);
if (!sky) throw new Error('Unrecorded sky');
mkdirSync(dir, { recursive: true });
const atlas = resolve(dir, 'props.jpg');
const props = await readProps(bytes => writeFileSync(atlas, bytes));
const textures = { props: { color: atlas } };
const surfaces = {};
for (const [name, id] of Object.entries({ ...town.materials, ...config.surfaces })) {
  const color = new Texture();
  color.name = name;
  surfaces[name] = { color, arm: new Texture(), normal: new Texture() };
  const maps = textures[name] = {};
  for (const channel of Object.keys(surfaces[name])) {
    maps[channel] = resolve('public/assets/textures/settlement', id + '-' + channel + '.webp');
  }
}

function warehouse() {
  const gap = o => Math.hypot(o.x - building.x, o.z - building.z);
  const [item] = plan.buildings.filter(o => o.kind === 'warehouse').sort((a, b) => gap(a) - gap(b));
  if (!item) throw new Error('Missing warehouse across the street');
  const architecture = generatedHouseArchitecture(item.kind, item.variant, item.grammar);
  const recipe = buildingRecipe(plan.profile.style, item.kind, item.variant, { architecture });
  return withWorkshopSurfaceOverrides(surfaces, () => createProceduralWorkshopComponentParts(recipe)).map(part => {
    const mesh = new Mesh(part.geometry, part.material);
    if (part.matrix) mesh.geometry.applyMatrix4(part.matrix);
    mesh.position.set(item.x, item.pad, -item.z);
    mesh.rotation.y = Math.PI - item.yaw;
    return mesh;
  });
}

function ground() {
  const { width, depth, offset, tint, repeat } = config.ground;
  const geo = new PlaneGeometry(width, depth, width, depth).rotateX(-Math.PI / 2);
  const { position, uv } = geo.attributes;
  const x = building.x, z = -building.z + offset;
  for (let i = 0; i < position.count; i++) {
    position.setY(i, getHeight(town.centre.x + x + position.getX(i), town.centre.z + z + position.getZ(i)));
    uv.setXY(i, uv.getX(i) * repeat[0], uv.getY(i) * repeat[1]);
  }
  geo.computeVertexNormals();
  const mesh = new Mesh(geo, new MeshStandardMaterial({ color: tint, map: surfaces.cobble.color, roughness: 0.8 }));
  mesh.material.userData.workshopSlot = 'street';
  mesh.position.set(x, 0, z);
  return mesh;
}

const cameras = referenceCameras(control, settings, building);
const lights = referenceLights(room, sky);
const meshes = [...review.meshes(props, surfaces), ground(), ...warehouse()].map(mesh => referenceMesh(mesh, building, config));
const triangles = meshes.reduce((n, m) => n + m.indices.length / 3, 0);
const hashes = Object.fromEntries(Object.entries(textures).map(([role, maps]) =>
  [role, Object.fromEntries(Object.entries(maps).map(([channel, file]) => [channel, hash(readFileSync(file))]))]));
const scene = { cameras, lights, meshes, config, hashes };
const fingerprint = hash(JSON.stringify(scene));
writeFileSync(resolve(dir, 'scene.json'), JSON.stringify({ ...scene, textures, fingerprint }));
console.log('Exported', triangles, 'triangles,', Object.keys(cameras).length, 'views to', dir, fingerprint);
