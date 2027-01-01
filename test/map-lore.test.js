import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import test from 'node:test';
import yaml from 'js-yaml';
import { biomeIds, landOf } from '../scripts/lib/map-lore.mjs';

const lore = yaml.load(fs.readFileSync('config/map-lore.yaml', 'utf8'));
const map = JSON.parse(fs.readFileSync(`maps/${lore.map}`, 'utf8')), { cells, rivers, states } = map.pack;
const drawn = JSON.parse(execFileSync('git', ['show', `${lore.source}:maps/${lore.map}`], { encoding: 'utf8', maxBuffer: 2 ** 27 }));
const LAND = 20;

test('the lore changes the land and not its shape: coast, towns, borders and rivers are as they were drawn', () => {
  assert.ok(cells.every(({ h }, id) => (h >= LAND) === (drawn.pack.cells[id].h >= LAND)));
  const kept = ({ p, c, state, province, culture, burg, r, pop, f, t }) => ({ p, c, state, province, culture, burg, r, pop, f, t });
  assert.deepEqual(cells.map(kept), drawn.pack.cells.map(kept));
  for (const key of ['burgs', 'states', 'rivers', 'routes', 'vertices']) assert.deepEqual(map.pack[key], drawn.pack[key], key);
});

test('no river climbs', () => {
  for (const { i, cells: way } of rivers) {
    const beds = way.map((id) => cells[id]).filter((cell) => cell?.h >= LAND).map(({ h }) => h);
    assert.ok(beds.every((bed, at) => at === 0 || bed <= beds[at - 1]), `river ${i}`);
  }
});

test('every cell wears the biome that its realm\'s rows give it', () => {
  const ids = biomeIds(), realmOf = new Map(cells.filter(({ h }) => h >= LAND).map(({ g, state }) => [g, states[state].name]));
  for (const { g, h, biome, t, r } of cells) {
    if (h < LAND) continue;
    const { temp, prec } = map.grid.cells[g];
    assert.equal(biome, ids.get(landOf(lore.realms[realmOf.get(g)].land, { temperature: temp, rain: prec, height: h, inland: t, river: r > 0 })));
  }
  for (const { land } of Object.values(lore.realms)) for (const row of land) assert.ok(ids.has(row.biome), row.biome);
});

test('each basin is a hot desert', () => {
  for (const { at, realm } of lore.basins) {
    const middle = cells.filter(({ h, state }) => h >= LAND && states[state].name === realm).sort((a, b) => Math.hypot(a.p[0] - at[0], a.p[1] - at[1]) - Math.hypot(b.p[0] - at[0], b.p[1] - at[1]))[0];
    assert.equal(middle.biome, biomeIds().get('hot desert'));
  }
});
