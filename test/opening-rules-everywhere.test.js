import assert from 'node:assert/strict';
import test from 'node:test';
import { FaceLedger } from '../src/editor/architecture/FaceLedger.js';
import { gableFront } from '../src/editor/locations/generators/frostgardKit.js';
import { galleryDwelling } from '../src/editor/locations/generators/stoneholdDwellings.js';
import { CANOPY_HOME, HOME_BAYS } from '../src/editor/world/settlements/grown/canopyHomeForm.js';
import { GROWN_OPENINGS, grownBayOpenings } from '../src/editor/world/settlements/grown/grownOpenings.js';
import { ROOT_WORKSHOP, workshopRibs } from '../src/editor/world/settlements/grown/rootWorkshopForm.js';
import { buildingEaves, buildingOpeningZones } from '../src/editor/world/settlements/SettlementBuildingCatalog.js';
import { rect } from '../src/editor/world/settlements/SettlementGeometry.js';
import { SettlementOccupancy } from '../src/editor/world/settlements/SettlementOccupancy.js';

const occupancyOf = () => new SettlementOccupancy({ streets: [], isBuildable: () => true, sampleHeight: () => 0 });

test('an upper window looks out over a low neighbour, not into a high one', () => {
  const occupancy = occupancyOf(), zones = [{ kind: 'window', x: 3.4, z: 0, sill: 5, width: 1, depth: 0.8, nx: 1, nz: 0 }], beside = rect(6.5, 0, 6, 6, 0);
  occupancy.claim(rect(0, 0, 6, 6, 0), { top: 7 });
  occupancy.reserveOpenings(rect(0, 0, 6, 6, 0), zones);
  assert.equal(occupancy.opens(beside, [], 4), true);
  assert.equal(occupancy.opens(beside, [], 6), false);
  // The same, with the newcomer the one who looks out.
  const low = occupancyOf(), high = occupancyOf();
  low.claim(beside, { top: 4 });
  high.claim(beside, { top: 6 });
  assert.equal(low.opens(rect(0, 0, 6, 6, 0), zones, 7), true);
  assert.equal(high.opens(rect(0, 0, 6, 6, 0), zones, 7), false);
});

test('a pooled house asks room for the windows of every floor', () => {
  const zones = buildingOpeningZones('granite-slate', 'townhouse', 1);
  assert.ok(zones.some(({ kind }) => kind === 'door'));
  assert.ok(zones.filter(({ kind, sill }) => kind === 'window' && sill > 2).length > 10);
  assert.ok(zones.every(({ sill }) => sill < buildingEaves('townhouse', 1) * 1.6));
});

test('the canopy home has its door and every window it asks for, and crowded ribs would cost it some', () => {
  const openings = HOME_BAYS.map(({ opening }) => opening);
  assert.equal(openings[0], 'door');
  assert.equal(openings.filter(opening => opening === 'window').length, 5);
  const narrow = grownBayOpenings({ ...CANOPY_HOME.room, bays: 22 }, { 0: 'door', 3: 'window' });
  assert.deepEqual(narrow.filter(Boolean), []);
  assert.ok(GROWN_OPENINGS.window.sill > 0.5);
});

test('one walks into the root workshop between two of its posts', () => {
  const { entrance, half } = ROOT_WORKSHOP, face = new FaceLedger({ width: half.width * 2 + 1, height: 3 });
  for (const share of workshopRibs()) face.build({ box: [share * half.width - 0.17, 0, share * half.width + 0.17, 3] });
  assert.equal(face.refusal({ kind: 'door', u: entrance.x, v: 0, width: entrance.width, height: entrance.height }), null);
});

/** A builder that only remembers what it was given. */
const listener = () => {
  const lights = [], props = [];
  return { lights, props, prop: (key, geometry) => props.push({ key, geometry }), light: at => lights.push(at), emit() {}, flame() {}, range: (a, b) => (a + b) / 2, random: () => 0.5, nav: { block() {} } };
};

test('a hall front of any width keeps its windows off its door and its corners', () => {
  for (const [width, windows] of [[12.4, 2], [9, 2], [7.2, 2], [4.4, 0]]) {
    const b = listener();
    gableFront(b, { x: 0, y: 0, z: 0 }, { width, wallHeight: 4.2, roofRise: 4 });
    const panes = b.props.filter(({ key }) => key === 'glow').map(({ geometry }) => { geometry.computeBoundingBox(); return geometry.boundingBox; });
    const lit = panes.filter(({ min, max }) => Math.abs(max.x - min.x - 0.8) < 0.15);
    assert.equal(lit.length, windows, `${width} m wide`);
    for (const { min, max } of lit) assert.ok(Math.min(Math.abs(min.x), Math.abs(max.x)) > 1.15 + 0.3 && Math.max(Math.abs(min.x), Math.abs(max.x)) < width / 2, `${width} m wide`);
  }
});

test('a gallery dwelling shows a door one can use or a lit window', () => {
  for (const side of [-1, 1]) {
    const door = listener(), lit = listener();
    galleryDwelling(door, { x: 0, y: 7, z: 0 }, side, 'door', '#ffb066');
    galleryDwelling(lit, { x: 0, y: 7, z: 0 }, side, 'window', '#ffb066');
    assert.equal(door.lights.length, 0);
    assert.equal(lit.lights.length, 1);
    assert.ok(lit.lights[0].x * side < 0, 'the light falls on the gallery');
  }
});
