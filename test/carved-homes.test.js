import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three/webgpu';
import { generateLocation } from '../src/editor/locations/LocationBuilder.js';
import { GlowTone } from '../src/editor/locations/gen/GlowTone.js';
import { bridgeWay } from '../src/editor/locations/generators/cavern/carved/CarvedHomes.js';
import { CarvedSkin } from '../src/editor/locations/generators/cavern/carved/CarvedSkin.js';
import { carveFacade, deepestCut } from '../src/editor/locations/generators/cavern/carved/carveFacade.js';
import { ORNAMENT_NAMES } from '../src/editor/locations/generators/cavern/carved/ornaments.js';
import { planHomes } from '../src/editor/locations/generators/cavern/carved/planHomes.js';
import { cliffHost, columnHost } from '../src/editor/locations/generators/cavern/carved/rockHosts.js';
import { outside } from '../src/editor/locations/generators/cavern/cavernGeometry.js';
import { LOCATION_GENERATORS } from '../src/editor/locations/generators/index.js';
import { createRng } from '../src/editor/locations/gen/noise.js';
import { catalog, cities, walk } from './helpers/umbrakorTowns.js';

const FACTIONS = catalog.entrances.umbrakor.factions.map(({ id }) => id);
const EYE = 1.6, MOST_TRIANGLES = 6000;
const homesOf = ({ site, plan }) => planHomes(plan, site.seed, { count: plan.hanging, crowned: Boolean(site.params.crown && plan.market.core === 'citadel' && plan.market.crown) });
/** The largest town of each faction, the hardest to fit. */
const largest = FACTIONS.map(id => cities.filter(({ faction }) => faction === id).toSorted((a, b) => b.needs.population - a.needs.population)[0]);

const hostOf = ({ type, at, yaw, width, radius, top, height }, { batter }) => (type === 'front'
  ? { host: cliffHost(at, yaw, { batter }), width }
  : { host: columnHost(at, yaw, v => (type === 'spire' ? radius * (1 - 0.2 * v / height) : radius + (top - radius) * v / height)), width: Math.PI * 2 * radius });

test('four factions share the realm, and each has a style and a light of its own', () => {
  assert.deepEqual([...FACTIONS].sort(), ['houses', 'temple', 'warden', 'web']);
  const towns = Map.groupBy(cities, ({ faction }) => faction);
  for (const id of FACTIONS) assert.ok(towns.get(id).length >= 10, `${id}: ${towns.get(id).length}`);
  assert.equal(cities.find(({ town }) => town.capital).faction, 'temple');
  const params = FACTIONS.map(id => towns.get(id)[0].site.params);
  for (const pick of [p => p.carving.opening, p => p.carving.ornaments, p => p.landmark, p => p.windowTint, p => p.crystalTint, p => p.cloth, p => p.glow.swaps]) {
    assert.equal(new Set(params.map(p => JSON.stringify(pick(p)))).size, FACTIONS.length, String(pick));
  }
  // Spiders belong to one people only.
  for (const [index, id] of FACTIONS.entries()) {
    const { carving, landmark, gateWeb } = params[index], webs = carving.ornaments.some(name => ['web', 'legs'].includes(name));
    assert.deepEqual([webs, landmark === 'web', gateWeb], Array(3).fill(id === 'web'), id);
    for (const name of carving.ornaments) assert.ok(ORNAMENT_NAMES.includes(name), name);
  }
});

test('a glow takes the place\'s colour, painted or named, and keeps its brightness and its pale parts', () => {
  const tone = new GlowTone({ '#79e3c4': '#ff0000' });
  assert.equal(tone.tint('#79E3C4'), '#ff0000');
  assert.equal(tone.tint('#123456'), '#123456');
  const { r, g, b } = new THREE.Color('#79e3c4'), painted = [r, g, b, 0.5, 0.5, 0.5];
  tone.paint(painted);
  assert.ok(painted[0] > painted[1] * 2 && Math.abs(painted[0] - g) < 1e-6);
  assert.deepEqual(painted.slice(3), [0.5, 0.5, 0.5]);
});

test('a carved face is whole, looks outward and stays light', () => {
  for (const { site: { params: { carving } } } of largest) {
    for (const closed of [false, true]) {
      const width = closed ? Math.PI * 7.4 : 7, host = closed ? columnHost({ x: 0, y: 0, z: 0 }, 0, () => 3.7) : cliffHost({ x: 0, y: 0, z: 0 }, 0, carving);
      const skin = new CarvedSkin(host);
      carveFacade(skin, { width, height: 12, closed }, carving, createRng(5));
      let triangles = 0;
      for (const { material, geometry } of skin.parts()) {
        const { array } = geometry.attributes.position;
        assert.ok(array.every(Number.isFinite), material);
        triangles += array.length / 9;
        if (!['window', 'door'].includes(material)) continue;
        for (let i = 0; i < array.length; i += 9) {
          const [a, b, c] = [0, 3, 6].map(k => new THREE.Vector3(...array.slice(i + k, i + k + 3)));
          const normal = b.clone().sub(a).cross(c.sub(a)), out = closed ? a.clone().setY(0) : new THREE.Vector3(0, 0, 1);
          if (normal.length() > 1e-6) assert.ok(normal.dot(out) > 0, `${carving.opening} ${material} faces into the rock`);
        }
      }
      assert.ok(triangles > 200 && triangles < MOST_TRIANGLES, `${carving.opening}: ${triangles}`);
    }
  }
});

test('hanging houses keep clear of every place below, and a small town has none', () => {
  let houses = 0;
  for (const city of cities) {
    const hanging = homesOf(city).filter(({ type }) => type === 'hanging'), { ledge, market, districts } = city.plan;
    houses += hanging.length;
    assert.ok(hanging.length <= city.plan.hanging);
    for (const { at, top } of hanging) {
      for (const place of [ledge, market, ...districts]) assert.ok(outside(place, at.x, at.z) > top && at.y > place.at.y + 8, `town ${city.id}`);
    }
  }
  assert.ok(houses >= 20, `${houses}`);
  assert.ok(cities.filter(({ needs }) => needs.population < 2000).every(({ plan }) => plan.hanging === 0));
});

for (const city of largest) {
  test(`in the largest ${city.faction} city every opening is clear of rock, every door is reached and nobody walks in stone`, () => {
    const { site } = city, { carving } = site.params, { grid, ...rest } = generateLocation(site, LOCATION_GENERATORS[site.generatorKey]);
    const homes = homesOf(city), ground = walk(rest);
    for (const home of homes) {
      const { host, width } = hostOf(home, carving), where = `${home.type} at ${Object.values(home.at).map(Math.round)}`;
      for (let u = 0.75 - width / 2; u <= width / 2 - 0.75; u += 0.5) {
        for (let v = 0.6; v < home.height - 1; v += 0.5) {
          for (const d of [deepestCut(carving), -0.2]) {
            const { x, y, z } = host(u, v, d);
            assert.ok(grid.sample(x, y, z) >= 0, `${where}: rock in the way ${u.toFixed(1)}, ${v.toFixed(1)}`);
          }
        }
      }
      if (home.type === 'hanging') {
        const way = bridgeWay(grid, home);
        assert.ok(way, `${where} has no bridge`);
        assert.ok(grid.sample(home.at.x + way.dx * (way.reach + 1), home.at.y, home.at.z + way.dz * (way.reach + 1)) < 0, where);
      } else if (!home.far) {
        const door = host(0, 0, -1);
        assert.ok(ground.some(({ x, y, z }) => Math.hypot(x - door.x, z - door.z) < 1.5 && Math.abs(y - door.y) < 1.2), `${where}: door out of reach`);
      }
    }
    const inRock = ground.filter(({ x, y, z }) => grid.sample(x, y + EYE, z) < 0);
    assert.ok(inRock.length <= ground.length * 0.002, `${inRock.length} of ${ground.length} spots put the eye in rock`);
  });
}
