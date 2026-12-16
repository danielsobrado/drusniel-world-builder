import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import yaml from 'js-yaml';
import { readProps } from './lib/interior-review/baseline.mjs';
import { CHANNELS, directional, interpolated, probeGrid, receivers } from './lib/interior-review/bounce.mjs';
import { reviewWorld } from './lib/interior-review/world.mjs';
import { addRoom, HOUSE_SHELL, houseShell, roomHeight } from '../src/editor/world/settlements/view/SettlementInteriorGeometry.js';
import { InteriorBuilder } from '../src/editor/world/settlements/view/interior/InteriorBuilder.js';
import { RoomBounce } from '../src/editor/world/settlements/view/interior/RoomBounce.js';

const load = name => yaml.load(readFileSync('config/qa/' + name + '.yaml', 'utf8'));
const { bounce: settings } = load('interior-bounce');
const check = load('interior-bounce-check');
const props = await readProps();
const { plan } = reviewWorld();
const scores = new Map(), tilted = new Map(), times = new Map();

/** Squared error and reference of the fire channels and of the openings, over total light. */
function score(table, name, values, reference, direct) {
  const row = table.get(name) ?? table.set(name, [0, 0, 0, 0, 0, 0]).get(name);
  values.forEach((light, i) => light.forEach((value, c) => {
    const at = c < 3 ? 0 : 3;
    row[at] += (value - reference[i][c]) ** 2;
    row[at + 1] += reference[i][c] ** 2;
    row[at + 2] += (reference[i][c] + direct[i][c]) ** 2;
  }));
}
function timed(name, work) {
  const start = performance.now();
  const result = work();
  const row = times.get(name) ?? times.set(name, []).get(name);
  row.push(performance.now() - start);
  return result;
}

let rooms = 0, vertices = 0;
const energy = [0, 0, 0, 0, 0, 0];
for (const kind of check.kinds) {
  const buildings = plan.buildings.filter(b => b.kind === kind && houseShell(b)).slice(0, check.roomsPerKind);
  for (const building of buildings) {
    const shell = houseShell(building);
    const standard = new InteriorBuilder(), builder = new InteriorBuilder({ bounce: settings });
    const { lights } = timed('standard room', () => addRoom(standard, building, shell, props));
    timed('room with bounce', () => addRoom(builder, building, shell, props));
    const surfaces = builder.bounce;
    const fresh = (patch, rays) => new RoomBounce(surfaces, (p, n) => builder.lightAt(p, n), { patch, rays });
    const points = receivers(surfaces, check.receivers, check.tilt, 1 + rooms);
    const truth = fresh(settings.patch, check.referenceRays);
    const reference = points.map(({ point, n }) => truth.gather(point, n));
    const direct = points.map(({ point, n }) => [...builder.lightAt(point, n)]);
    const compare = (name, at) => score(scores, name, points.map(p => interpolated(surfaces, p, at)), reference, direct);

    compare('No bounce', () => new Array(CHANNELS).fill(0));
    // Its fixed share is drawn through the contact occlusion in the tint.
    score(scores, 'Standard bake', points.map(({ point, n }, i) => {
      const open = standard.occlusion(point, n);
      return [...standard.lightAt(point, n)].map((value, c) => (value - direct[i][c]) * open);
    }), reference, direct);
    for (const size of check.grids) {
      const name = `Grid ${size.join(' × ')}`;
      const floor = building.pad + HOUSE_SHELL.floorOffset;
      compare(name, timed(name, () => probeGrid(fresh(settings.patch, check.gridRays), shell, floor, roomHeight(building), size)));
    }
    for (const [patch, rays] of check.patches) {
      const name = `Patches ${patch} m, ${rays} rays`;
      const candidate = fresh(patch, rays);
      timed(name, () => {
        for (let i = 0; i < surfaces.positions.length; i += 3) candidate.at(surfaces.positions.slice(i, i + 3), surfaces.normals.slice(i, i + 3));
      });
      compare(name, (p, n) => candidate.at(p, n));
    }
    const limit = fresh(settings.patch, check.limitRays);
    compare('Every vertex', (p, n) => limit.gather(p, n));

    const bent = points.map(({ point, tilted: n }) => truth.gather(point, n));
    score(tilted, 'One value', points.map(p => interpolated(surfaces, p, (q, n) => limit.gather(q, n))), bent, direct);
    score(tilted, 'Three directions', points.map(p => interpolated(surfaces, p, directional((q, d) => limit.gather(q, d), p.tilted))), bent, direct);

    if (!lights.some(light => !light.sky)) assert.ok(reference.every(light => light[0] + light[1] + light[2] === 0), 'warm light without a fire');
    reference.forEach((light, i) => {
      energy[0] += light[0] + light[1] + light[2];
      energy[1] += direct[i][0] + direct[i][1] + direct[i][2];
      energy[2] += light[3] + light[4] + light[5];
      energy[3] += direct[i][3] + direct[i][4] + direct[i][5];
    });
    rooms += 1;
    vertices += surfaces.positions.length / 3;
  }
}
const percent = (a, b) => `${(100 * Math.sqrt(a / b)).toFixed(1)} %`;
const report = table => console.table(Object.fromEntries([...table].map(([name, r]) => [name, {
  'fire, bounce': percent(r[0], r[1]), 'fire, total': percent(r[0], r[2]),
  'openings, bounce': percent(r[3], r[4]), 'openings, total': percent(r[3], r[5]),
}])));
console.log(`${rooms} rooms, ${Math.round(vertices / rooms)} reflecting vertices each. RMS error against ${check.referenceRays} rays.`);
console.log('Bounce over direct light', { fire: (energy[0] / energy[1]).toFixed(3), openings: (energy[2] / energy[3]).toFixed(3) });
report(scores);
console.log(`Texture normal ${check.tilt}° off the face`);
report(tilted);
console.table(Object.fromEntries([...times].map(([name, ms]) => {
  ms.sort((a, b) => a - b);
  return [name, { 'median ms': Math.round(ms[ms.length >> 1]), 'max ms': Math.round(ms.at(-1)) }];
})));
