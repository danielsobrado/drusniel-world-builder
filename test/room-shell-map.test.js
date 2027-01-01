import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import yaml from 'js-yaml';
import { DataUtils, MeshBasicMaterial } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { buildingDoor } from '../src/editor/world/settlements/SettlementBuildingCatalog.js';
import { drainJob } from '../src/editor/world/settlements/SettlementArrayJobs.js';
import { houseShell, roomLevels, settlementInteriorJob } from '../src/editor/world/settlements/view/SettlementInteriorGeometry.js';
import { bakeRoomUpdate } from '../src/editor/world/settlements/view/interior/InteriorFrameBake.js';
import { interiorContext, interiorFinish } from '../src/editor/world/settlements/view/interior/InteriorFinish.js';
import { lightPatch } from '../src/editor/world/settlements/view/interior/InteriorLightRanges.js';
import { createInteriorMeshes } from '../src/editor/world/settlements/view/interior/InteriorMeshes.js';
import { InteriorRoomIndex } from '../src/editor/world/settlements/view/interior/InteriorRoomIndex.js';
import { frameGroupBytes } from '../src/editor/world/settlements/view/interior/InteriorTransfer.js';
import { NEUTRAL_MOOD } from '../src/editor/world/settlements/view/interior/RoomMood.js';
import { interiorPropPack, mergePacks, INTERIOR_FURNISHINGS_PACK, INTERIOR_PROP_PACK } from '../src/editor/world/settlements/view/interior/RoomProps.js';
import { SHELL_CHANNELS, SHELL_LAYERS, onShell, shellExtent, shellFaces, shellLayout } from '../src/editor/world/settlements/view/interior/RoomShellLayout.js';

const load = name => yaml.load(readFileSync('config/' + name + '.yaml', 'utf8'));
const lighting = load('interior-lighting');
const { bounce } = load('qa/interior-bounce');
const detail = { ...load('interior-construction'), ...load('qa/interior-residency'), timber: load('qa/marlne-joinery').timber };
const context = interiorContext({ settlement: { id: 8, cellX: 0, cellZ: 0 }, plan: {}, tileSize: 2 });
const { bake } = lighting.shellMap;

// Node has no image decoder: the packs' shapes are all a bake reads.
async function pack(path) {
  const loader = new GLTFLoader().register(() => ({ name: 'geometry-only', loadMaterial: async () => new MeshBasicMaterial() }));
  const data = readFileSync('public/' + path);
  const { scene } = await loader.parseAsync(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength), '');
  return interiorPropPack(scene);
}
const props = mergePacks(await pack(INTERIOR_PROP_PACK), await pack(INTERIOR_FURNISHINGS_PACK));

const at = (kind, x, variant = 0) => ({ kind, variant, door: buildingDoor('granite-slate', kind, variant), x, z: -16, yaw: 0.3, pad: 10 });

function refine(building) {
  const landmark = lighting.landmarks.kinds.includes(building.kind) ? { landmark: lighting.landmarks } : {};
  return bakeRoomUpdate({ building, refine: true, lightOnly: false, limits: detail.finish, recipe: interiorFinish(building, context, detail),
    lighting: { bounce: { ...bounce, highlights: true, transportGrid: lighting.transport.grid, shellMap: bake, ageing: lighting.ageing, ...landmark }, moods: [NEUTRAL_MOOD] } }, props);
}

test('the six faces of any room fit the map without touching', () => {
  for (const extent of [[3, 2.2, 3], [6.5, 2.7, 4.9], [5, 2.6, 14], [22, 6, 11]]) {
    const layout = shellLayout(extent, bake), taken = new Uint8Array(bake.side ** 2);
    assert.ok(layout.size >= bake.texel);
    for (const { x, y, columns, lines } of shellFaces(extent, layout)) {
      assert.ok(x + columns <= bake.side && y + lines <= layout.used && layout.used <= bake.side, String(extent));
      for (let j = y; j < y + lines; j++) for (let i = x; i < x + columns; i++) assert.equal(taken[j * bake.side + i]++, 0);
    }
  }
});

test('floors, ceilings and what stands a hand proud of a wall take their light from the map', () => {
  const room = { shell: { x0: -3, x1: 3, back: -2, inner: 2 }, floor: 10, height: 2.5 };
  assert.ok(onShell([0, 10.01, 0], [0, 1, 0], room, bake));
  assert.ok(onShell([0, 12.5, 0], [0, -1, 0], room, bake));
  assert.ok(onShell([-2.9, 11, 0], [1, 0, 0], room, bake));
  assert.ok(!onShell([0, 10.75, 0], [0, 1, 0], room, bake), 'a table top');
  assert.ok(!onShell([-2.4, 11, 0], [1, 0, 0], room, bake), 'a counter front');
  assert.ok(!onShell([-2.9, 11, 0], [-1, 0, 0], room, bake), 'the back of a post');
});

test('a room furnished from the packs exchanges its light with the standard room, whichever pieces the packs stand in for', () => {
  let furnished = 0;
  for (const kind of ['tavern', 'house', 'townhouse', 'farmhouse']) for (const x of [8, 41]) {
    const building = at(kind, x), index = new InteriorRoomIndex();
    if (!houseShell(building)) continue;
    const arrays = drainJob(settlementInteriorJob({ buildings: [building] }, props, null, index, { ...lighting, detail }));
    const { channels } = refine(building);
    const room = Object.assign(index.rooms[0], { meshes: createInteriorMeshes(arrays, {}, new Map(), { live: true }) });
    if (channels.some(({ materialKey }) => materialKey === 'furnishings')) furnished++;
    assert.doesNotThrow(() => lightPatch(room, channels, false, Infinity), `${kind} at ${x}`);
  }
  assert.ok(furnished > 3);
});

test('furniture shades the floor it stands on, and the map holds only finite light', () => {
  const building = at('tavern', 8), shell = houseShell(building), levels = roomLevels(building);
  const { groups: [{ shellMap, hearthAt }] } = refine(building);
  const extent = shellExtent(shell, levels.height), layout = shellLayout(extent, bake);
  assert.equal(shellMap.length, bake.side * layout.used * SHELL_LAYERS * SHELL_CHANNELS);
  const values = Float32Array.from(shellMap, DataUtils.fromHalfFloat);
  assert.ok(values.every(Number.isFinite));
  assert.ok(hearthAt[2] > shell.back && hearthAt[1] > 0);
  const [floor] = shellFaces(extent, layout), fire = [], open = [];
  for (let j = 0; j < floor.lines; j++) for (let i = 0; i < floor.columns; i++) {
    fire.push(values[(j * bake.side + i) * SHELL_CHANNELS]);
    open.push(values[((layout.used + j) * bake.side + i) * SHELL_CHANNELS + 3]);
  }
  const spread = list => { const sorted = [...list].sort((a, b) => a - b); return [sorted[Math.floor(sorted.length * 0.05)], sorted[Math.floor(sorted.length * 0.5)]]; };
  const [sheltered, usual] = spread(open);
  assert.ok(sheltered < usual * 0.75, `${sheltered} under furniture against ${usual}`);
  const [dark, lit] = spread(fire);
  assert.ok(dark < lit * 0.5);
});

test('the map fits the largest room inside its byte budget', () => {
  for (const kind of lighting.landmarks.kinds) {
    const { groups, channels } = refine(at(kind, 8));
    const light = channels.flatMap(Object.values).filter(ArrayBuffer.isView).reduce((sum, { byteLength }) => sum + byteLength, 0);
    // The furniture's own triangles are the first thing a full room gives up (InteriorFrameStage).
    const bytes = groups.reduce((sum, group) => sum + frameGroupBytes(group), light) - (groups[0].shadowTree?.byteLength ?? 0);
    assert.ok(groups.every(({ skyTint }) => skyTint), `${kind} keeps its second return`);
    assert.ok(bytes <= lighting.updateBytes, `${kind}: ${bytes}`);
  }
});
