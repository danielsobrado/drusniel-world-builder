import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { MeshBasicMaterial, REVISION } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { overcastSkyLook, resolveSkyLook, skyPresetNames } from '../../../src/editor/stylized/sky/SkyLook.js';
import { drainJob } from '../../../src/editor/world/settlements/SettlementArrayJobs.js';
import { HOUSE_SHELL, houseShell, roomSolids, settlementInteriorJob } from '../../../src/editor/world/settlements/view/SettlementInteriorGeometry.js';
import { INTERIOR_PROP_PACK, interiorPropPack } from '../../../src/editor/world/settlements/view/interior/RoomProps.js';
import { checkEntrance, reviewCamera, roomPoint, routeColliders, walkRoute } from './route.mjs';

const packPath = 'public/' + INTERIOR_PROP_PACK;

export async function readProps(onAtlas) {
  // Node has no image decoder. Hash the entire GLB and use the runtime mesh extraction.
  const loader = new GLTFLoader().register(() => ({
    name: 'geometry-only', loadMaterial: async () => new MeshBasicMaterial(),
  }));
  const data = readFileSync(packPath);
  const { scene, parser } = await loader.parseAsync(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength), '');
  if (onAtlas) {
    const [image] = parser.json.images;
    if (image?.mimeType !== 'image/jpeg' || parser.json.images.length !== 1) throw new Error('Expected one JPEG prop atlas');
    onAtlas(new Uint8Array(await parser.getDependency('bufferView', image.bufferView)));
  }
  const pack = interiorPropPack(scene);
  if (!pack.props.size) throw new Error('Empty interior scan pack');
  return pack;
}

function sha256(data) {
  return createHash('sha256').update(data).digest('hex');
}

function fingerprints({ inputs, town }) {
  const files = [...inputs, packPath, 'public/assets/textures/noise/world-noise.png'];
  for (const id of Object.values(town.materials)) {
    for (const channel of ['color', 'normal', 'arm']) files.push('public/assets/textures/settlement/' + id + '-' + channel + '.webp');
  }
  return Object.fromEntries(files.map(path => {
    const data = /\.(json|yaml)$/.test(path) ? readFileSync(path, 'utf8').replaceAll('\r\n', '\n') : readFileSync(path);
    return [path, sha256(data)];
  }));
}

function geometry(building, pack) {
  const groups = drainJob(settlementInteriorJob({ buildings: [building] }, pack));
  let vertices = 0, triangles = 0, bytes = 0, scanTriangles = 0;
  for (const group of groups) {
    vertices += group.positions.length / 3;
    triangles += group.indices.length / 3;
    if (group.materialKey === 'props') scanTriangles += group.indices.length / 3;
    for (const value of Object.values(group)) if (ArrayBuffer.isView(value)) bytes += value.byteLength;
  }
  return { groups: groups.length, vertices, triangles, scanTriangles, bytes };
}

function reviewRoom(room, { town, plan, settlement, config, capsule, provider, getHeight, fixture }, pack) {
  const source = plan.buildings[room.index];
  checkEntrance(room, source, capsule);
  const { kind, variant, x, z, pad, yaw, door, grammar } = source;
  const building = { kind, variant, x, z, pad, yaw, door, grammar };
  const frame = { building, settlement, tileSize: town.tileSize };
  const path = room.path.map(point => roomPoint(frame, point));
  const colliders = routeColliders(provider, path);
  if (!colliders.length) throw new Error('Missing settlement colliders for ' + kind);
  const { player } = config;
  const { samples, stops } = walkRoute({ path, colliders, getHeight, player, capsule, spacing: fixture.sampleSpacing });
  const cameras = Object.fromEntries(Object.entries(room.views).map(([name, { at, target }]) =>
    [name, reviewCamera(frame, stops[at], target, player)]));
  return {
    index: room.index, building, floor: pad + HOUSE_SHELL.floorOffset, samples, stops, cameras,
    solidsSha256: sha256(JSON.stringify(roomSolids(building, houseShell(building)))),
    procedural: geometry(source, null), scanned: geometry(source, pack),
  };
}

export function reviewLight({ preset, cover }, { stylizedSurface, renderer }) {
  if (!skyPresetNames().includes(preset) || !(cover >= 0 && cover <= 1)) throw new Error('Invalid review sky');
  const sky = stylizedSurface.sky;
  const look = overcastSkyLook(resolveSkyLook(sky, preset), cover);
  return { preset, cover, look, exposure: renderer.toneMappingExposure * look.exposure };
}

export async function baseline(world) {
  const { fixture, town, config } = world;
  const { antialias, forceWebGL, toneMappingExposure } = config.renderer;
  const sky = config.stylizedSurface.sky;
  const pack = await readProps();
  const rooms = fixture.rooms.map(room => reviewRoom(room, world, pack));
  return {
    town, sha256: fingerprints(world),
    renderer: { three: REVISION, backend: forceWebGL ? 'WebGL' : 'WebGPU', resolution: fixture.resolution,
      antialias, toneMapping: 'ACESFilmic', toneMappingExposure,
      shadows: Object.fromEntries(Object.entries(sky).filter(([key]) => /^(shadow|overcastShadow)/.test(key))) },
    skies: fixture.skies.map(spec => reviewLight(spec, config)),
    sampleSpacing: fixture.sampleSpacing, rooms,
  };
}
