import { readFileSync } from 'node:fs';
import { strict as assert } from 'node:assert';
import yaml from 'js-yaml';
import { readProps } from './lib/interior-review/baseline.mjs';
import { reviewWorld } from './lib/interior-review/world.mjs';
import { drainJob } from '../src/editor/world/settlements/SettlementArrayJobs.js';
import { houseShell, settlementInteriorJob } from '../src/editor/world/settlements/view/SettlementInteriorGeometry.js';
import { frameRole } from '../src/editor/world/settlements/view/interior/InteriorRoomIndex.js';
import { interiorConstruction } from '../src/editor/world/settlements/view/interior/InteriorConstruction.js';
import { tavernLayout } from '../src/editor/performance/qa/tavern/TavernLayout.js';
import { tavernBatches } from '../src/editor/performance/qa/tavern/TavernGeometry.js';

const load = name => yaml.load(readFileSync('config/' + name + '.yaml', 'utf8'));
const joinery = { ...load('qa/marlne-surfaces'), ...load('qa/marlne-joinery') };
const settings = { ...load('interior-construction'), timber: joinery.timber };
const frame = { ...joinery, frame: { ...settings.frame, ...load('qa/marlne-frame').frame } };
const props = await readProps();
const { plan, fixture, settlement, provider, town } = reviewWorld();
const generator = provider.terrainView.worldStore.generator;
const tileSize = town.tileSize;
const factory = interiorConstruction({ generator, settlement, plan, tileSize }, settings);

function count(groups) {
  let triangles = 0, bytes = 0;
  for (const group of groups) {
    triangles += group.indices.length / 3;
    for (const value of Object.values(group)) if (ArrayBuffer.isView(value)) bytes += value.byteLength;
  }
  return { groups: groups.length, triangles, bytes };
}

function compare(label, build) {
  const cases = [false, true].map(candidate => ({ candidate, ...count(build(candidate)), times: [] }));
  for (let i = 0; i < 24; i++) {
    for (const item of i % 2 ? cases : [...cases].reverse()) {
      const start = performance.now();
      const groups = build(item.candidate);
      const elapsed = performance.now() - start;
      if (i >= 4) item.times.push(elapsed);
      assert.equal(count(groups).triangles, item.triangles);
    }
  }
  for (const { times, ...stats } of cases) {
    times.sort((a, b) => a - b);
    console.log(label, { ...stats, medianMs: Number(((times[9] + times[10]) / 2).toFixed(3)) });
  }
}

for (const { kind, index } of fixture.rooms) {
  const building = plan.buildings[index];
  compare(kind, active => drainJob(settlementInteriorJob({ buildings: [building] }, props, active ? factory : null)));
  if (kind === 'tavern') {
    const room = tavernLayout(building, load('qa/marlne-tavern'), 'open');
    for (const pack of [null, props]) {
      compare(pack ? 'two-room scans' : 'two-room procedural', active => tavernBatches(room, pack, active ? frame : joinery));
    }
  }
}

// Stream one building at a time to bound scratch memory independently of the size of the town.
const field = generator.ensureSettlementField();
const samples = new Map();
for (const { settlement: burg } of field.entries) {
  const climate = generator.sampleEnvironmentClimate(burg.cellX, burg.cellZ);
  if (!climate.valid) continue;
  const band = Math.min(3, Math.floor(climate.moisture * 4));
  const previous = samples.get(band);
  if (!previous || burg.population < previous.population) samples.set(band, burg);
}
for (const burg of [settlement, ...samples.values()]) {
  const { plan: local } = field.ensurePlan(field.findById(burg.id));
  const recipe = interiorConstruction({ generator, settlement: burg, plan: local, tileSize }, settings);
  let rooms = 0, fallback = 0, triangles = 0, bytes = 0;
  for (const building of local.buildings) {
    const shell = houseShell(building);
    if (!shell) continue;
    if (!recipe(building, shell)) fallback++;
    const groups = drainJob(settlementInteriorJob({ buildings: [building] }, props, recipe));
    const original = drainJob(settlementInteriorJob({ buildings: [building] }, props));
    const retained = batches => batches.filter(group => !frameRole(group.materialKey));
    assert.deepEqual(retained(groups), retained(original), 'Unexpected change outside the replaceable frame');
    for (const group of groups) assert.ok(group.positions.every(Number.isFinite) && group.uvs.every(Number.isFinite));
    const totals = count(groups);
    triangles += totals.triangles;
    bytes += totals.bytes;
    rooms++;
  }
  console.log(burg.id, burg.name, { rooms, fallback, triangles, bytes });
}
