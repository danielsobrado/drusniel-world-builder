import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import yaml from 'js-yaml';
import { addRoom, HOUSE_SHELL, houseShell } from '../src/editor/world/settlements/view/SettlementInteriorGeometry.js';
import { InteriorBuilder } from '../src/editor/world/settlements/view/interior/InteriorBuilder.js';
import { roomWindowFrame } from '../src/editor/world/settlements/view/interior/WindowFrame.js';
import { reviewWorld } from './lib/interior-review/world.mjs';
import { readProps } from './lib/interior-review/baseline.mjs';
import { receivers, surfaceArea } from './lib/interior-review/bounce.mjs';
import { basisAngles, basisWeights, fromPatch, paneFlux, patchArea, projectedPatch, sunThrough, tracedPatch } from './lib/interior-review/sunlight.mjs';

const load = name => yaml.load(readFileSync(`config/qa/${name}.yaml`, 'utf8'));
const { bounce: settings } = load('interior-bounce');
const check = load('interior-sunlight-check');
const { azimuths, elevations } = check.bakedRange;
const suns = check.azimuths.flatMap(azimuth => check.elevations.map(elevation => [azimuth, elevation]));
const props = await readProps();
const { plan } = reviewWorld();

const mean = values => values.reduce((sum, value) => sum + value, 0) / values.length;

/** Per candidate and room: the estimate beside the reference, at every receiver and sun. */
const table = new Map();
const reference = [], glowing = [], energyIn = [], energyOut = [];
/** The patch is drawn this much stronger than the glow of its window. */
const { roomWindowGain } = yaml.load(readFileSync('config/settlement-visual-quality.yaml', 'utf8')).lighting;
const record = (name, value) => (table.get(name) ?? table.set(name, []).get(name)).push(value);
let rooms = 0;

for (const kind of check.kinds) {
  let left = check.roomsPerKind;
  for (const building of plan.buildings) {
    const shell = building.kind === kind && left ? houseShell(building) : null;
    if (!shell) continue;
    const builder = new InteriorBuilder({ bounce: settings });
    const { windows } = addRoom(builder, building, shell, props);
    if (!windows) continue;
    left -= 1;
    const { bounce } = builder, { tracer, reflectance } = bounce;
    const floor = building.pad + HOUSE_SHELL.floorOffset, frame = roomWindowFrame(shell, floor);
    const side = rooms % 2 ? 1 : -1;
    const points = receivers(bounce, check.receivers, 0, 1 + rooms);
    const corner = (list, i) => list.slice(i * 3, i * 3 + 3);
    /** What the screen shows of a value held per vertex. */
    const shown = (point, at) => point.vertices.reduce((sum, v, k) => sum + point.weights[k] * at(corner(bounce.positions, v), corner(bounce.normals, v)), 0);
    const area = surfaceArea(bounce);
    const samples = check.pane[0] * check.pane[1];
    const traced = angles => {
      const sun = sunThrough(side, ...angles), lights = tracedPatch(bounce, reflectance, frame, side, sun, check.pane);
      const size = patchArea(sun, samples, [0, 1, 0]);
      const at = (p, n) => fromPatch(lights, p, n, size, tracer);
      at.reflected = lights.reduce((sum, light) => sum + light.flux, 0);
      return at;
    };
    const baked = check.bases.map(basis => {
      const held = basisAngles(basis, azimuths, elevations).map(traced);
      return points.map(point => held.map(at => shown(point, at)));
    });
    const glow = points.map(point => [0, 1, 2].map(opening => shown(point, (p, n) => {
      const direct = builder.lightAt(p, n)[3 + opening];
      return direct + bounce.at(p, n)[3 + opening];
    })));
    for (const angles of suns) {
      const sun = sunThrough(side, ...angles), flux = paneFlux(sun), truth = traced(angles);
      const readings = points.map(({ point, n }) => flux * truth(point, n));
      reference.push(...readings);
      energyIn.push(mean(readings) * area);
      energyOut.push(flux * truth.reflected);
      for (const weights of glow) {
        const value = (weights[0] * Math.max(0, sun[2]) + weights[side < 0 ? 1 : 2] * Math.abs(sun[0])) / roomWindowGain;
        glowing.push(value);
        record('Window glow drawn today', value);
      }
      points.forEach(point => record('Every vertex, this sun', flux * shown(point, truth)));
      check.bases.forEach((basis, b) => {
        const weights = basisWeights(basis, azimuths, elevations, ...angles);
        baked[b].forEach(held => record(`Baked ${basis.join(' × ')} suns`, flux * held.reduce((sum, value, i) => sum + value * weights[i], 0)));
      });
      for (const count of check.lights) for (const depth of [true, false]) {
        const lights = projectedPatch(shell, floor, frame, side, sun, count, depth);
        const size = patchArea(sun, lights.length, lights[0].n);
        points.forEach(point => record(`${lights.length} runtime light${lights.length > 1 ? 's' : ''}${depth ? '' : ', room depth unknown'}`,
          flux * shown(point, (p, n) => fromPatch(lights, p, n, size))));
      }
    }
    rooms += 1;
  }
}

const square = values => values.reduce((sum, value) => sum + value * value, 0);
const energy = square(reference), total = square(reference.map((value, i) => value + glowing[i]));
const percent = value => `${(100 * Math.sqrt(value)).toFixed(value < 1e-2 ? 2 : 1)} %`;
const rows = { 'No bounce': { 'of the bounce': percent(1), 'of sunlit glow and bounce': percent(energy / total) } };
for (const [name, values] of table) {
  // One factor for the whole set stands in for a tuned reflectance.
  const scale = values.reduce((sum, value, i) => sum + value * reference[i], 0) / square(values);
  const error = square(values.map((value, i) => value * scale - reference[i]));
  rows[name] = { 'of the bounce': percent(error / energy), 'of sunlit glow and bounce': percent(error / total),
    'best factor': scale.toFixed(3), 'mean ÷ traced': (mean(values) / mean(reference)).toFixed(2) };
}
const balance = mean(energyIn) / mean(energyOut);
// Some leaves through the doorway. More than was sent back would be an error in the reference.
assert.ok(balance > 0.8 && balance < 1.05, `unbalanced reference: ${balance}`);
const ratio = reference.map((value, i) => value / Math.max(glowing[i], 1e-6)).sort((a, b) => a - b);
console.log(`${rooms} rooms, ${suns.length} suns, ${reference.length} readings.`);
console.log(`Mean bounce ${mean(reference).toExponential(2)} of a fully lit patch. Received over reflected energy ${balance.toFixed(2)}.`);
console.log('Bounce over the glow at the same point', Object.fromEntries([50, 90, 99].map(p => [`p${p}`, ratio[Math.floor((ratio.length - 1) * p / 100)].toFixed(4)])));
console.log('RMS error');
console.table(rows);
