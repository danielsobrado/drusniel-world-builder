import assert from 'node:assert/strict';
import test from 'node:test';
import { holdWalks } from '../src/editor/locations/generators/hold/holdWalks.js';
import { peopleHold } from '../src/editor/locations/generators/hold/peopleHold.js';
import { dwarfGeometry, LOOKS } from '../src/editor/locations/residents/mockDwarves.js';
import { ResidentRoutines } from '../src/editor/locations/residents/ResidentRoutines.js';
import { holds, walkable } from './helpers/stoneholdTowns.js';

const peopled = holds.map(({ id, plan, site }) => {
  const { nav, stood } = walkable(plan, site.params, site.seed), walks = holdWalks(plan, nav);
  return { id, plan, nav, stood, walks, people: peopleHold({ plan, walks, stood, carving: site.params.carving, rules: site.params.people, seed: site.seed }) };
});
const of = (people, trade) => people.filter((person) => person.trade === trade);

test('every hold has its watch, a smith to each forge, a trader to each stall, and people on every floor', () => {
  for (const { id, plan, stood, walks, people } of peopled) {
    assert.equal(of(people, 'guard').length, 4, `town ${id}`);
    assert.equal(of(people, 'smith').length, plan.homes.filter(({ manner }) => manner === 'forge').length, `town ${id}: smiths`);
    assert.equal(of(people, 'trader').length, stood.filter(({ kind }) => kind === 'stall').length, `town ${id}: traders`);
    assert.ok(people.length <= 32);
    for (const { trade } of people) assert.ok(LOOKS[trade], trade);
    const heights = new Set(people.map(({ home }) => Math.round(walks.points[home].y)));
    assert.ok(heights.size >= 2, `town ${id}: nobody on the terraces`);
  }
});

test('everybody can get from home to work and back, over ground one can stand on', () => {
  for (const { id, nav, walks, people } of peopled) {
    for (const { x, y, z } of walks.points) assert.ok(nav.standAt(x, z, y + 0.3) !== null, `town ${id}`);
    for (const { home, work, haunts, trade } of people) for (const goal of [...(work ? [work.point] : []), ...haunts]) {
      assert.ok(walks.towards(goal)[home] >= 0, `town ${id}: a ${trade} cannot get home`);
    }
  }
});

test('by day the streets are walked and by night only the watch is out, and nobody leaves the ground', () => {
  for (const { id, nav, walks, people } of peopled.slice(0, 6)) {
    const routines = new ResidentRoutines({ walks, people, hour: 12 }), begun = routines.people.map(({ x, z }) => ({ x, z }));
    const pass = (seconds, hour) => {
      for (let time = 0; time < seconds; time += 0.1) {
        routines.update(0.1, hour);
        if (Math.round(time * 10) % 10 === 0) for (const { x, y, z, record } of routines.people) assert.ok(nav.standAt(x, z, y + 0.35) !== null, `town ${id}: a ${record.trade} off the ground at ${x.toFixed(1)}, ${z.toFixed(1)}`);
      }
    };
    pass(60, 12);
    assert.ok(routines.people.filter(({ x, z }, index) => Math.hypot(x - begun[index].x, z - begun[index].z) > 2).length >= 2, `town ${id}: nobody moves`);
    assert.ok(routines.people.every(({ shown }) => shown === 1));
    pass(240, 2);
    for (const { record, shown } of routines.people) assert.equal(shown, Number(record.trade === 'guard'), `town ${id}: a ${record.trade} at night`);
    pass(240, 12);
    for (const { record, working } of routines.people) assert.equal(working, record.work !== null, `town ${id}: a ${record.trade} not at work`);
  }
});

test('the stand-in dwarves keep a small budget', () => {
  for (const figure of new Set(Object.values(LOOKS).flat())) {
    const { index, attributes } = dwarfGeometry(figure);
    assert.ok(index.count / 3 < 6000, `${figure}: ${index.count / 3} triangles`);
    assert.ok(attributes.position.array.every(Number.isFinite));
  }
});
