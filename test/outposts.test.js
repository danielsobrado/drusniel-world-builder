import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import yaml from 'js-yaml';
import { regionBuildings } from '../scripts/generate-region-peoples.mjs';
import { residentManifest } from '../src/editor/actors/ResidentManifest.js';
import { FaceLedger } from '../src/editor/architecture/FaceLedger.js';
import { formedSolids } from '../src/editor/world/settlements/formed/FormedKinds.js';
import { COURSE, halfWidthAt, standingSpans } from '../src/editor/world/settlements/ruins/ruinWall.js';
import { RUIN_KINDS, RUIN_VARIANTS, WATCHTOWER, ruinForm } from '../src/editor/world/settlements/ruins/ruinForms.js';
import { buildingEntry, buildingOpeningZones } from '../src/editor/world/settlements/SettlementBuildingCatalog.js';
import { rect, rectsOverlap } from '../src/editor/world/settlements/SettlementGeometry.js';
import { SettlementOccupancy } from '../src/editor/world/settlements/SettlementOccupancy.js';
import { placeOutposts } from '../src/editor/world/settlements/SettlementOutposts.js';
import { planSettlement } from '../src/editor/world/settlements/SettlementPlanner.js';
import { OUTPOST, SETTLEMENT_STYLES, settlementProfile } from '../src/editor/world/settlements/SettlementProfile.js';
import { buildSettlementMeshData } from '../src/editor/world/settlements/view/SettlementMeshData.js';
import { settlementSkylineArrays } from '../src/editor/world/settlements/view/SettlementSkylineGeometry.js';
import { wardrobe } from './helpers/people.js';

const { regions } = yaml.load(readFileSync('config/region-peoples.yaml', 'utf8')), rules = regions.umbrakor.outposts;
const TILE = 2, ROAD_X = 900;
const hills = (x, z) => 40 + Math.sin(x / 90) * 9 + Math.cos(z / 70) * 9;
const town = (id, cellX, cellZ, extra = {}) => ({ id, name: `Town ${id}`, culture: 9, stateName: "Umbra'kor", population: 2, citadel: true, cellX, cellZ, ...extra });
const towns = Array.from({ length: 10 }, (_, index) => town(index + 1, (index % 5) * 1400, Math.floor(index / 5) * 1500));
const world = (change = {}) => ({
  settlements: towns, worldSeed: 7, tileSize: TILE, sampleGround: (x, z) => hills(x * TILE, z * TILE), isBuildable: () => true,
  tracksNear: (x, z, radius) => (Math.abs(x * TILE - ROAD_X) < radius * TILE ? [{}] : []), ...change,
});
const metres = (a, b) => Math.hypot(a.cellX - b.cellX, a.cellZ - b.cellZ) * TILE;

test('outposts keep to their rules: how many, how far from towns, roads and one another', () => {
  for (let worldSeed = 1; worldSeed <= 8; worldSeed += 1) {
    const outposts = placeOutposts(world({ worldSeed }));
    assert.equal(outposts.length, Math.round(towns.length * rules.perTown));
    assert.equal(outposts.filter(({ outpost }) => outpost === 'tower').length, Math.round(outposts.length * rules.kept));
    for (const site of outposts) {
      assert.ok(towns.every((other) => metres(site, other) >= rules.distance[0] * 0.99));
      assert.ok(towns.some((other) => metres(site, other) <= rules.distance[1]));
      assert.ok(outposts.every((other) => other === site || metres(site, other) >= rules.apart));
      assert.ok(Math.abs(site.cellX * TILE - ROAD_X) > OUTPOST.reach + rules.roads - 1);
      assert.ok(!towns.some(({ id }) => id === site.id) && site.population === 0 && !site.citadel);
      assert.equal(settlementProfile(site).outpost, site.outpost);
    }
    assert.deepEqual(outposts, placeOutposts(world({ worldSeed })), 'the same every time');
  }
  assert.notDeepEqual(placeOutposts(world({ worldSeed: 1 })), placeOutposts(world({ worldSeed: 2 })));
});

test('there is none in water, on flat or broken ground, or for a people of the surface', () => {
  assert.deepEqual(placeOutposts(world({ isBuildable: () => false })), []);
  assert.deepEqual(placeOutposts(world({ sampleGround: () => 40 })), []);
  assert.deepEqual(placeOutposts(world({ sampleGround: (x, z) => hills(x * 40, z * 40) })), []);
  assert.deepEqual(placeOutposts(world({ settlements: towns.map((each) => ({ ...each, stateName: 'Contia' })) })), []);
});

test('outposts: a mistake in the rules is named', () => {
  const broken = (change) => () => { const copy = structuredClone(regions); change(copy); return regionBuildings(copy); };
  assert.throws(broken(({ umbrakor }) => { umbrakor.outposts.kept = 2; }), /umbrakor.outposts.kept needs a share/);
  assert.throws(broken(({ umbrakor }) => { umbrakor.outposts.distance = [900, 600]; }), /umbrakor.outposts.distance needs/);
  assert.throws(broken(({ contia }) => { contia.outposts = rules; }), /contia.outposts: only an underground region/);
});

test('an outpost is one to three pieces apart from one another, with no street, home or resident', () => {
  const settings = { maxPerSettlement: 30 }, seen = new Set();
  for (let worldSeed = 1; worldSeed <= 40; worldSeed += 1) {
    for (const outpost of ['ruin', 'tower']) {
      const settlement = { ...town(1_000_001, 10, 20), name: '', population: 0, citadel: false, outpost };
      const plan = planSettlement({ settlement, worldSeed, sampleHeight: (x, z) => hills(x, z) / 3 });
      assert.ok(plan.buildings.length >= 1 && plan.buildings.length <= 3);
      assert.equal(plan.buildings.some(({ kind }) => kind === WATCHTOWER), outpost === 'tower');
      assert.ok(plan.buildings.every(({ kind }) => RUIN_KINDS.includes(kind)));
      assert.deepEqual([plan.streets, plan.squares, plan.fields], [[], [], []]);
      const boxes = plan.buildings.map(({ x, z, width, depth, yaw }) => rect(x, z, width, depth, yaw));
      boxes.forEach((box, index) => {
        assert.ok(Math.hypot(box.x, box.z) + box.radius < OUTPOST.reach, 'it keeps inside its reach');
        for (const other of boxes.slice(index + 1)) assert.ok(!rectsOverlap(box, other, 0));
        for (const strip of SettlementOccupancy.before(box, buildingOpeningZones(plan.profile.style.key, plan.buildings[index].kind, plan.buildings[index].variant))) {
          assert.ok(boxes.every((other) => other === box || !rectsOverlap(strip, other, 0)), 'every door is free');
        }
      });
      plan.buildings.forEach(({ kind }) => seen.add(kind));
      const guards = residentManifest(settlement, { tileSize: TILE, worldSeed, settings, wardens: plan.profile.wardens, wardrobe });
      assert.equal(guards.length, outpost === 'tower' ? OUTPOST.wardens : 0);
    }
  }
  assert.equal(seen.size, RUIN_KINDS.length);
});

const forms = RUIN_KINDS.flatMap((kind) => Array.from({ length: RUIN_VARIANTS }, (_, variant) => ({ kind, variant, form: ruinForm(kind, variant) })));

test('every course of a ruin lies on the one below it, and its openings follow the rules', () => {
  for (const { kind, form: { walls } } of forms) {
    for (const wall of walls) {
      for (let low = COURSE; low < wall.height; low += COURSE) {
        const below = standingSpans({ ...wall, openings: [] }, low - COURSE, low);
        for (const [from, to] of standingSpans({ ...wall, openings: [] }, low, low + COURSE)) {
          for (let u = from + 0.05; u < to; u += 0.1) {
            assert.ok(below.some(([a, b]) => [-wall.length, 0, wall.length].some((turn) => a + turn <= u && b + turn >= u)), `${kind} at ${low}`);
          }
        }
      }
      const ledger = new FaceLedger(wall);
      for (const opening of wall.openings) {
        assert.equal(ledger.refusal(opening), null, kind);
        ledger.openings.push(opening);
        for (const side of [-1, 0, 1]) assert.ok(wall.top(opening.u + side * opening.width / 2) >= opening.v + opening.height, `${kind}: wall over its openings`);
        assert.ok(halfWidthAt(opening, opening.v + 0.1) === opening.width / 2);
      }
    }
  }
});

test('ruin meshes are sound, stay on their plot and cost little far off', () => {
  for (const { kind, variant } of forms) {
    const { data: { near, far } } = buildSettlementMeshData(SETTLEMENT_STYLES[0], kind, variant), [width, depth] = buildingEntry(kind, variant).footprint;
    const triangles = (parts) => parts.reduce((sum, { index }) => sum + index.length / 3, 0);
    for (const { attributes: { position, normal }, index } of [...near, ...far]) {
      assert.ok(position.array.every(Number.isFinite) && index.every((at) => at < position.array.length / 3));
      for (let at = 0; at < position.array.length; at += 3) {
        assert.ok(Math.abs(position.array[at]) < width / 2 + 0.3 && Math.abs(position.array[at + 2]) < depth / 2 + 0.3, `${kind} ${variant} leaves its plot`);
        assert.ok(Math.abs(Math.hypot(...normal.array.slice(at, at + 3)) - 1) < 1e-3);
      }
    }
    assert.ok(triangles(near) < 20000 && triangles(far) < triangles(near) * 0.25, `${kind}: ${triangles(near)}, ${triangles(far)}`);
  }
});

/** Whether a walker 0.35 m round and 1.8 m tall may stand at a point of a piece, in its footprint's frame. */
const free = (solids, x, z) => solids.every(({ x: cx, z: cz, y, yaw, width, depth, height }) => {
  const dx = x - cx, dz = z - cz, sin = Math.sin(yaw), cos = Math.cos(yaw);
  return y > 1.8 || y + height < 0.35 || Math.hypot(Math.max(0, Math.abs(dx * cos - dz * sin) - width / 2), Math.max(0, Math.abs(dx * sin + dz * cos) - depth / 2)) > 0.35;
});

test('one walks through every open door, and through nothing else that stands', () => {
  for (const { kind, variant, form } of forms) {
    const solids = formedSolids(kind, variant), { door } = buildingEntry(kind, variant), [{ thickness, openings }] = form.walls, shut = openings[0].shut;
    for (let z = door.z + 1.2; z > door.z - thickness - 0.9; z -= 0.1) {
      const passes = free(solids, door.x, z);
      if (!shut) assert.ok(passes, `${kind} ${variant}: blocked at ${z.toFixed(1)}`);
    }
    if (shut) assert.ok(!free(solids, door.x, door.z - thickness / 2), `${kind} is walled up`);
    // Beside the door the wall is as solid as it looks.
    for (const { host, length, thickness: thick, openings: gaps, top } of form.walls) {
      for (let u = -length / 2 + 0.3; u < length / 2 - 0.3; u += 0.4) {
        if (top(u) < 0.5 || gaps.some((gap) => gap.kind === 'door' && Math.abs(gap.u - u) < gap.width / 2 + 0.4)) continue;
        const [x, , z] = host.at(u, 0, thick / 2);
        assert.ok(!free(solids, -x, z), `${kind} ${variant}: a gap at ${u.toFixed(1)}`);
      }
    }
  }
});

test('from afar a ruin is its own walls, seen from outside', () => {
  for (const { kind, variant } of forms) {
    const [width, depth] = buildingEntry(kind, variant).footprint;
    const { positions, indices } = settlementSkylineArrays({ buildings: [{ kind, variant, x: 0, z: 0, yaw: 0.4, pad: 3, width, depth }], props: [] }, SETTLEMENT_STYLES[0]);
    assert.ok(indices.length / 3 < 400, `${kind} ${indices.length / 3}`);
    let volume = 0;
    for (let at = 0; at < indices.length; at += 3) {
      const [a, b, c] = [0, 1, 2].map((corner) => Array.from(positions.slice(indices[at + corner] * 3, indices[at + corner] * 3 + 3)));
      volume += a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0]);
    }
    assert.ok(volume > 0, `${kind} is inside out`);
  }
});
