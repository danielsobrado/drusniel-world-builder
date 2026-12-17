import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import yaml from 'js-yaml';
import { generateLocation } from '../src/editor/locations/LocationBuilder.js';
import { createRng } from '../src/editor/locations/gen/noise.js';
import { planFace } from '../src/editor/locations/generators/cavern/carved/facePlan.js';
import { deepestCut, styleOf } from '../src/editor/locations/generators/cavern/carved/carveFacade.js';
import { cliffHost } from '../src/editor/locations/generators/cavern/carved/rockHosts.js';
import { depthIn } from '../src/editor/locations/generators/hold/holdGeometry.js';
import { RISE, planHold } from '../src/editor/locations/generators/hold/planHold.js';
import * as mountainHold from '../src/editor/locations/generators/MountainHoldGenerator.js';
import * as skylitHold from '../src/editor/locations/generators/SkylitHoldGenerator.js';
import { OPENING_RULES } from '../src/editor/architecture/OpeningRules.generated.js';
import { holds, walkable } from './helpers/stoneholdTowns.js';
import { catalog, walk } from './helpers/umbrakorTowns.js';

const CLANS = ['crown', 'forge', 'mine'];
const reached = (ground, { at, yaw }) => ground.some(({ x, y, z }) => Math.hypot(x - at.x - Math.sin(yaw), z - at.z - Math.cos(yaw)) < 1.5 && Math.abs(y - at.y) < 1);
const PROGRAMMES = [[11, 2, 1, 2], [18, 2, 2, 3], [25, 2, 2, 4], [32, 3, 3, 5], [46, 3, 4, 6]].map(([homes, levels, forges, stalls]) => ({ homes, levels, forges, stalls }));

test('the towns that keep a hold are those whose people do, by one list in both files', () => {
  const { regions } = yaml.load(readFileSync('config/region-peoples.yaml', 'utf8'));
  for (const [region, { delved }] of Object.entries(regions)) assert.deepEqual(catalog.entrances[region]?.peoples, delved, region);
  assert.ok(holds.length > 12);
  assert.deepEqual([...new Set(holds.map(({ faction }) => faction))].sort(), CLANS);
});

test('every hold can be walked from its gate to every door, on every floor', () => {
  const check = (plan, params, seed, name) => {
    const ground = walk(walkable(plan, params, seed));
    for (const home of plan.homes) assert.ok(reached(ground, home), `${name}: no way to ${home.manner ?? 'a home'} on floor ${home.level}`);
  };
  for (const { plan, site, id } of holds) check(plan, site.params, site.seed, `town ${id}`);
  for (let seed = 1; seed <= 40; seed += 1) {
    const programme = PROGRAMMES[seed % PROGRAMMES.length];
    check({ ...planHold(programme, seed * 977), programme }, holds[seed % holds.length].site.params, seed, `seed ${seed}`);
  }
});

test('a hold has its halls, its forges and one open home to each floor, and no two are alike', () => {
  for (const { plan: { homes, levels, hall, gate }, programme, id } of holds) {
    assert.deepEqual([hall.room.kind, gate.room.kind], ['council', 'gate'], id);
    assert.equal(homes.filter(({ manner }) => manner === 'forge').length, programme.forges, `town ${id}: forges`);
    for (const { index } of levels) assert.equal(homes.filter(({ level, room }) => level === index && room?.kind === 'home').length, 1, `town ${id}: an open home on floor ${index}`);
  }
  assert.equal(new Set(holds.map(({ plan }) => JSON.stringify(plan.homes.map(({ at }) => at)))).size, holds.length);
  assert.ok(new Set(holds.map(({ plan }) => plan.shape)).size >= 2);
});

test('homes lie in the wall they are cut from, side by side, below the terrace over them', () => {
  for (const { plan: { homes, levels, walls, flights, crossing }, id } of holds) {
    for (const home of homes) {
      const { at, yaw, width, height, level } = home, host = cliffHost(at, yaw);
      for (const u of [-width / 2, width / 2]) {
        const before = host(u, 0, -0.2), behind = host(u, 0, 1.2);
        assert.ok(depthIn(walls, levels[level].back, before.x, before.z) > 0 && depthIn(walls, levels[level].back, behind.x, behind.z) < 0, `town ${id}: a front off its wall`);
      }
      if (level < levels.length - 1 && !home.great) assert.ok(height < RISE - 0.5, `town ${id}: a home through the street over it`);
    }
    for (const [index, home] of homes.entries()) for (const other of homes.slice(index + 1)) {
      if (home.level === other.level && home.wall === other.wall) assert.ok(Math.abs(home.along - other.along) > (home.width + other.width) / 2 + 0.5, `town ${id}: two homes in one place`);
    }
    for (const { level, wall, span } of flights) for (const home of homes) {
      if (home.level === level && home.wall === wall.index) assert.ok(home.along + home.width / 2 < span[0] || home.along - home.width / 2 > span[1], `town ${id}: a home behind a flight`);
    }
    if (crossing) for (const end of [crossing.from, crossing.to]) for (const { level, at, width } of homes) {
      if (level === 0) assert.ok(Math.hypot(at.x - end.x, at.z - end.z) > width / 2 + 1.5, `town ${id}: a home under the foot of the bridge`);
    }
  }
});

test('every dwarven home has a door and windows one can use', () => {
  for (const clan of CLANS) {
    const { plan: { homes }, site: { params: { carving } }, id } = holds.find(({ faction }) => faction === clan), random = createRng(Number(id));
    for (const home of homes) {
      const { ledger } = planFace(home, styleOf(carving, home), random), kinds = ledger.openings.map(({ kind }) => kind);
      assert.ok(kinds.includes('door') && kinds.includes('window'), `${clan}: ${kinds}`);
      for (const { kind, width, height } of ledger.openings) assert.ok(width >= OPENING_RULES[kind].width - 1e-6 && height >= OPENING_RULES[kind].height - 1e-6, `${clan}: a ${kind} of ${width} by ${height}`);
    }
  }
});

test('the dwellings of the Mountain Hall follow the same rules, and one reaches every gallery from its gate', () => {
  const site = catalog.site('showcase-stonehold-hall'), random = createRng(site.seed);
  for (let dwelling = 0; dwelling < 12; dwelling += 1) {
    const kinds = planFace({ width: 5.3, height: 4 }, site.params.carving, random).ledger.openings.map(({ kind }) => kind);
    assert.ok(kinds.includes('door') && kinds.includes('window'), `${kinds}`);
  }
  const b = generateLocation(site, mountainHold), ground = walk(b);
  for (const side of [-1, 1]) assert.ok(ground.filter(({ x, y, z }) => y > 6.5 && x * side > 17 && z < -40 && z > -100).length > 150, 'the gallery');
  assert.ok(b.shafts.length >= 20, 'daylight comes down between the ribs');
});

test('nothing in the streets stands in a way, in something else or over an edge', () => {
  for (const { plan, site, id } of holds) {
    const { floor } = walkable(plan, site.params, site.seed), { solids, ways } = floor;
    assert.ok(solids.length > 15, `town ${id}: ${solids.length} things`);
    for (const [index, { at, radius }] of solids.entries()) {
      for (const other of solids.slice(index + 1)) assert.ok(Math.hypot(at.x - other.at.x, at.z - other.at.z) >= radius + other.radius, `town ${id}`);
    }
    assert.ok(ways.length > plan.homes.length);
  }
});

const largest = CLANS.map((clan) => holds.filter(({ faction }) => faction === clan).toSorted((a, b) => b.plan.homes.length - a.plan.homes.length)[0]);
for (const { faction, site, plan } of largest) {
  test(`the largest ${faction} hold lies open to the sky and keeps its budget`, () => {
    const b = generateLocation(site, skylitHold), { carving } = site.params;
    const triangles = [...b.props.values()].flat().reduce((sum, { attributes }) => sum + attributes.position.count / 3, 0);
    assert.ok(triangles < 741000, `${Math.round(triangles)} triangles`);
    for (const material of b.props.keys()) assert.ok(site.materials[material], `no material for ${material}`);
    // The sky is seen from the avenue and from before every door that no bridge passes over.
    const sky = plan.homes.filter(({ at, yaw }) => b.skyAbove(at.x + Math.sin(yaw) * 2, at.y + 2, at.z + Math.cos(yaw) * 2));
    assert.ok(sky.length >= plan.homes.length * 0.95, `${sky.length} of ${plan.homes.length} homes under the sky`);
    const { hall } = plan, host = cliffHost(hall.at, hall.yaw), face = deepestCut(styleOf(carving, hall));
    for (const [from, to] of hall.room.wells) {
      const { x, y, z } = host(0, 2, face + (from + to) / 2);
      assert.ok(b.skyAbove(x, y, z), 'a well of the council hall is blocked');
    }
    for (const { at, yaw, room, manner } of plan.homes.filter(({ room: own }) => own)) {
      const inside = cliffHost(at, yaw), depth = deepestCut(styleOf(carving, { manner }));
      for (const u of [-room.half + 0.4, 0, room.half - 0.4]) for (const d of [0.5, room.deep / 2, room.deep - 0.5]) {
        const { x, y, z } = inside(u, 1.6, depth + d);
        assert.ok(b.grid.sample(x, y, z) > 0, `rock in the ${room.kind}`);
      }
    }
  });
}
