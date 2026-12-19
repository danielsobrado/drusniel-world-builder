import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import yaml from 'js-yaml';
import { SETTLEMENT_STYLES, settlementProfile } from '../src/editor/world/settlements/SettlementProfile.js';
import { buildingDoor, SETTLEMENT_BUILDINGS } from '../src/editor/world/settlements/SettlementBuildingCatalog.js';
import { drainJob } from '../src/editor/world/settlements/SettlementArrayJobs.js';
import { addRoom, houseShell, roomHeight, settlementInteriorJob, HOUSE_SHELL } from '../src/editor/world/settlements/view/SettlementInteriorGeometry.js';
import { PLANK_FLOOR } from '../src/editor/world/settlements/view/interior/PlankFloor.js';
import { interiorConstruction } from '../src/editor/world/settlements/view/interior/InteriorConstruction.js';
import { interiorContext, interiorFinish, validateFinish } from '../src/editor/world/settlements/view/interior/InteriorFinish.js';
import { planRoom } from '../src/editor/world/settlements/view/interior/RoomPlan.js';
import { InteriorBuilder } from '../src/editor/world/settlements/view/interior/InteriorBuilder.js';
import { JOIST_DROP } from '../src/editor/world/settlements/view/interior/HearthLayout.js';

const config = path => yaml.load(readFileSync('config/' + path + '.yaml', 'utf8'));
const settings = { ...config('interior-construction'), timber: config('qa/marlne-joinery').timber };
const settlement = { id: 8, population: 6, cellX: -10, cellZ: 5, culture: 3 };
const site = { settlement, plan: { profile: settlementProfile(settlement) }, generator: { seed: 56 }, tileSize: 2 };
const building = { x: 8, z: -16, yaw: 0.84, kind: 'tavern', variant: 0, pad: 10, door: buildingDoor('granite-slate', 'tavern', 0) };
const build = (b, factory) => drainJob(settlementInteriorJob({ buildings: [b] }, null, factory));

test('canonical coordinates sample climate and persistent data drives weathering independently of ancestry', () => {
  const samples = [];
  const climate = { valid: true, temperature: 0.45, moisture: 0.96 };
  const ctx = interiorContext({ ...site, generator: { seed: 57, sampleEnvironmentClimate(x, z) {
    samples.push([x, z]);
    return climate;
  } } });
  const resolve = (data = {}, location = {}) => interiorFinish({ ...building, ...data }, { ...ctx, ...location }, settings);
  const wet = resolve();
  assert.deepEqual(samples[0], [-6, -3]);
  const dry = resolve({}, { sample: () => ({ ...climate, moisture: 0.2 }) });
  const frozen = resolve({}, { sample: () => ({ ...climate, temperature: -1 }) });
  assert.ok(wet.moss > 0 && wet.dirt > dry.dirt);
  assert.equal(dry.moss, 0);
  assert.equal(frozen.moss, 0);
  assert.deepEqual(dry.frame.stone.courses, wet.frame.stone.courses);
  assert.notDeepEqual(dry.frame.stone.rock, wet.frame.stone.rock);
  const cared = resolve({ grammar: { maintenance: 0.95 } });
  assert.ok(cared.moss < wet.moss && cared.frame.profile.bow < wet.frame.profile.bow);
  const high = resolve({ pad: 600 });
  assert.ok(high.frame.post > wet.frame.post && high.frame.stone.width > wet.frame.stone.width);
  const stout = resolve({}, { ancestry: 'dwarven' }), light = resolve({}, { ancestry: 'elven' });
  assert.ok(stout.frame.post > light.frame.post);
  assert.deepEqual([stout.quality, stout.dirt, stout.moss], [light.quality, light.dirt, light.moss]);
  assert.ok(resolve({}, { rank: 4 }).wear > resolve({}, { rank: 0 }).wear);
  assert.notDeepEqual(resolve({ x: building.x + 1 }).seed, wet.seed);
  assert.deepEqual(samples.at(-1), [-5.5, -3]);
  const unknown = resolve({}, { ancestry: 'unmapped', sample: () => null, port: false, wetland: false });
  assert.equal(unknown.moisture, settings.finish.neutralMoisture);
});

test('same canonical building repeats across reloads while other world seeds produce distinct geometry', () => {
  const factory = interiorConstruction(site, settings);
  const baseline = build(building);
  const candidate = build(building, factory);
  assert.deepEqual(build(building, interiorConstruction(site, settings)), candidate);
  assert.deepEqual(build(building), baseline);
  assert.deepEqual(candidate.map(g => g.materialKey).sort(), baseline.map(g => g.materialKey).sort());
  const wood = groups => groups.find(g => g.materialKey === 'wood').positions;
  const other = interiorConstruction({ ...site, generator: { seed: 58 } }, settings);
  assert.notDeepEqual(wood(build(building, other)), wood(candidate));
  assert.equal(factory(building, { ...houseShell(building), inner: houseShell(building).back + 1 }), null);
  const narrow = { ...building, door: { ...building.door, room: [-0.8, 0.8, -2, 2] } };
  assert.deepEqual(build(narrow, factory), build(narrow));
});

test('all catalog styles fit both jambs and preserve the opening, bearing height, furniture and lights', t => {
  const factory = interiorConstruction(site, settings);
  let count = 0;
  for (const { key } of SETTLEMENT_STYLES) for (const [kind, variants] of Object.entries(SETTLEMENT_BUILDINGS)) {
    for (const variant of variants.keys()) {
      const door = buildingDoor(key, kind, variant);
      const b = { ...building, kind, variant, door, yaw: 0, x: 0, z: 0 };
      const shell = houseShell(b);
      if (!shell) continue;
      const label = [key, kind, variant].join('/');
      const h = roomHeight(b), top = Math.min(h - 0.25, door.height - HOUSE_SHELL.floorOffset);
      const original = planRoom(b, shell, h);
      const layout = factory(b, shell);
      assert.ok(layout, label);
      assert.deepEqual(layout.pieces, original.pieces);
      assert.deepEqual(layout.lights, original.lights);
      assert.equal(layout.windows, original.windows);
      const builder = new InteriorBuilder();
      builder.enter(b);
      layout.drawFrame(builder, 0, h, top);
      for (const { positions, indices, normals, uvs } of builder.arrays()) {
        assert.ok(uvs.every(Number.isFinite) && normals.every(Number.isFinite) && positions.every(Number.isFinite), label);
        assert.ok(indices.every(index => index * 3 < positions.length), label);
        for (let i = 0; i < positions.length; i += 3) {
          const x = positions[i], y = positions[i + 1], z = -positions[i + 2];
          if (x > shell.doorLeft + 1e-5 && x < shell.doorRight - 1e-5 && z > shell.inner - 0.2) {
            assert.ok(y <= 0 || y >= top - 1e-5, label);
          }
          if (x > shell.x0 + 0.221 && x < shell.x1 - 0.221 && z > shell.back + 0.1 && z < shell.inner - 0.1) {
            assert.ok(y >= h - JOIST_DROP - 1e-5 && y <= h + 1e-5, label);
          }
        }
      }
      count++;
    }
  }
  t.diagnostic(count + ' enterable style/kind/variant combinations');
  assert.ok(count > 0);
});

test('malformed finish controls cannot request unbounded courses or invalid climate response', () => {
  for (const override of [{ stoneCourses: [2, 200] }, { highland: [140, 50] }, { mossStart: 1 }, { postWidth: [0.2, 0.1] },
    { traditions: { default: { mass: NaN } } }]) {
    assert.throws(() => validateFinish({ ...settings.finish, ...override }), /Invalid interior/);
  }
});

test('three generated settlement plans share one rule set with stable results in reverse visit order', async () => {
  const { planSettlement } = await import('../src/editor/world/settlements/SettlementPlanner.js');
  for (const [seed, culture, population, elevation] of [[74, 3, 0.15, 5], [25, 9, 0.72, 600], [101, 42, 0.33, 75]]) {
    const burg = { ...settlement, culture, population };
    const plan = planSettlement({ settlement: burg, worldSeed: seed, sampleHeight: () => elevation });
    const create = () => interiorConstruction({ ...site, generator: { seed }, settlement: burg, plan }, settings);
    const rooms = plan.buildings.filter(b => houseShell(b)).slice(0, 3);
    assert.ok(rooms.length > 1);
    const forward = create(), reverse = create();
    const results = rooms.map(b => build(b, forward));
    rooms.reverse().forEach((b, i) => assert.deepEqual(build(b, reverse), results.at(-1 - i)));
  }
});

test('the sealed deck alone closes every fitted wall and blocks direct pane light below the planks', () => {
  const b = { ...building, x: 0, z: 0, yaw: 0, pad: -HOUSE_SHELL.floorOffset };
  const shell = houseShell(b);
  const layout = interiorConstruction(site, settings)(b, shell);
  const builder = new InteriorBuilder();
  builder.sealFloor = true;
  addRoom(builder, b, shell, null, layout);
  const { x0, x1, back, inner } = shell;
  const counts = [0, 0, 0, 0];
  const near = (a, c) => Math.abs(a - c) < 1e-5;
  const overhang = PLANK_FLOOR.gap, setback = overhang / 2;
  const edges = [x0 - setback, x1 + setback, -back + setback, -inner - setback];
  const extent = [Infinity, -Infinity, -Infinity, Infinity];
  let lit = 0, backing = 0;
  for (const { materialKey, colors, positions, indices, windowFrame } of builder.arrays()) {
    if (!windowFrame) continue;
    for (let i = 0; i < indices.length; i += 3) {
      const corners = [...indices.subarray(i, i + 3)];
      const mask = j => colors[j * 4 + 3] & 3;
      const under = j => near(positions[j * 3 + 1], -PLANK_FLOOR.void);
      if (corners.every(under)) {
        backing++;
        for (const j of corners) {
          extent[0] = Math.min(extent[0], positions[j * 3]);
          extent[1] = Math.max(extent[1], positions[j * 3]);
          extent[2] = Math.max(extent[2], positions[j * 3 + 2]);
          extent[3] = Math.min(extent[3], positions[j * 3 + 2]);
        }
        assert.ok(corners.every(j => !mask(j)));
      }
      if (materialKey === 'wood' && corners.every(j => Math.abs(positions[j * 3 + 1]) < 0.012 && mask(j))) lit++;
      if (!corners.some(j => positions[j * 3 + 1] < -PLANK_FLOOR.void - 1e-5)) continue;
      assert.ok(corners.some(j => positions[j * 3 + 1] > 0), 'seal reaches behind the wall');
      assert.ok(corners.every(j => !mask(j)));
      for (const [k, edge] of edges.entries()) {
        if (corners.every(j => near(positions[j * 3 + (k < 2 ? 0 : 2)], edge))) {
          counts[k]++;
        }
      }
    }
  }
  assert.ok(lit && backing);
  assert.ok(extent[0] < edges[0] && extent[1] > edges[1] && extent[2] > edges[2] && extent[3] < edges[3],
    'backing extends past all four seals');
  assert.deepEqual(counts, [2, 2, 2, 2]);
});
