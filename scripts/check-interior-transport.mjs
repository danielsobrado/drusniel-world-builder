import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import yaml from 'js-yaml';
import { readProps } from './lib/interior-review/baseline.mjs';
import { SETTLEMENT_STYLES } from '../src/editor/world/settlements/SettlementProfile.js';
import { buildingDoor, SETTLEMENT_BUILDINGS } from '../src/editor/world/settlements/SettlementBuildingCatalog.js';
import { drainJob } from '../src/editor/world/settlements/SettlementArrayJobs.js';
import { houseShell } from '../src/editor/world/settlements/view/SettlementInteriorGeometry.js';
import { interiorCellJob } from '../src/editor/world/settlements/view/interior/InteriorCellBake.js';
import { bakeRoomUpdate } from '../src/editor/world/settlements/view/interior/InteriorFrameBake.js';
import { lightPatch } from '../src/editor/world/settlements/view/interior/InteriorLightRanges.js';
import { createInteriorMeshes } from '../src/editor/world/settlements/view/interior/InteriorMeshes.js';
import { roomMood } from '../src/editor/world/settlements/view/interior/RoomMood.js';
import { frameGroupBytes } from '../src/editor/world/settlements/view/interior/InteriorTransfer.js';
import { interiorContext, interiorFinish } from '../src/editor/world/settlements/view/interior/InteriorFinish.js';

const load = name => yaml.load(readFileSync('config/' + name + '.yaml', 'utf8'));
const { bounce } = load('qa/interior-bounce');
const { moods } = load('interior-moods');
const { residency } = load('qa/interior-residency');
const realms = Object.keys(moods.realms);
const detail = process.argv.includes('--detail');
const scanned = process.argv.includes('--scanned');
const props = scanned ? await readProps() : null;
if (scanned) assert.ok(props?.props?.size, 'Missing interior prop pack');
const settings = { ...load('interior-construction'), timber: load('qa/marlne-joinery').timber };
const context = interiorContext({ settlement: { id: 8, cellX: 0, cellZ: 0 }, plan: {}, tileSize: 2 });
const samples = process.argv.includes('--samples');
const fingerprint = process.argv.includes('--digest');
const room = process.argv.find(arg => arg.startsWith('--room='))?.slice('--room='.length);
const repeats = Number(process.argv.find(arg => arg.startsWith('--repeat='))?.slice('--repeat='.length) ?? 1);
assert.ok(Number.isSafeInteger(repeats) && repeats > 0, 'Expected a positive --repeat count');
const times = [];

function digest(groups) {
  const hash = createHash('sha256');
  for (const group of groups) {
    hash.update(group.materialKey);
    for (const [key, value] of Object.entries(group)) {
      if (!ArrayBuffer.isView(value)) continue;
      hash.update(JSON.stringify([key, value.constructor.name, value.length]));
      hash.update(value);
    }
  }
  return hash.digest('hex');
}

let ordinal = 0;
let maxBytes = 0, slowest = null;

for (const { key } of SETTLEMENT_STYLES) {
  for (const [kind, variants] of Object.entries(SETTLEMENT_BUILDINGS)) {
    for (const variant of variants.keys()) {
      const door = buildingDoor(key, kind, variant);
      const building = { kind, variant, door, x: 8, z: -16, yaw: ordinal * 0.3, pad: 10 };
      if (!houseShell(building)) continue;
      const realm = realms[ordinal++ % realms.length];
      if (room !== undefined && room !== [key, kind, variant].join('/')) continue;
      const lighting = { bounce, moods: [roomMood(moods, realm, kind)] };
      for (let run = 1; run <= repeats; run++) {
        measure(building, lighting, key, run);
      }
    }
  }
}
assert.ok(times.length, 'No matching room. Use --room=style/kind/variant');
assert.ok(maxBytes <= residency.maxBytes);
times.sort((a, b) => a - b);
console.log({ detail, scanned, rooms: times.length, maxBytes, medianMs: times[Math.floor(times.length / 2)], p95Ms: times[Math.ceil(times.length * 0.95) - 1],
  p99Ms: times[Math.ceil(times.length * 0.99) - 1], maxMs: times.at(-1), slowest });

function measure(building, lighting, key, run) {
  const { kind, variant } = building;
  const base = drainJob(interiorCellJob([building], props, 64, null, true));
  const meshes = createInteriorMeshes(base.groups, {}, new Map(), { live: true });
  const cpu = samples && process.threadCpuUsage?.();
  const start = performance.now();
  const recipe = detail ? interiorFinish(building, context, settings) : null;
  const { groups, channels } = bakeRoomUpdate({ building, lighting, recipe, limits: settings.finish, refine: true, lightOnly: !detail }, props);
  const ms = performance.now() - start;
  const used = cpu && process.threadCpuUsage(cpu);
  times.push(ms);
  if (!slowest || ms > slowest.ms) slowest = { key, kind, variant, ms };
  for (const { color, fire } of channels) assert.ok((color ?? fire).every(Number.isFinite), [key, kind, variant].join('/'));
  const patch = lightPatch({ meshes, lightRanges: base.lights[0] }, channels, !detail, residency.maxBytes);
  let bytes = patch.bytes;
  for (const group of groups) bytes += frameGroupBytes(group);
  if (bytes > residency.maxBytes) console.error({ key, kind, variant, bytes });
  maxBytes = Math.max(maxBytes, bytes);
  if (samples || fingerprint) console.log(JSON.stringify({
    key, kind, variant, run, ms, threadMs: used ? (used.user + used.system) / 1000 : null, bytes,
    digest: fingerprint ? digest([...base.groups, ...groups, ...channels]) : undefined,
  }));
  patch.apply(1);
  patch.setEmitters(0, 1);
  patch.restore();
  for (const mesh of meshes) {
    mesh.geometry.dispose();
    mesh.material.dispose();
  }
}
