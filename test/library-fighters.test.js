import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import yaml from 'js-yaml';
import * as THREE from 'three/webgpu';
import { BLOW } from '@drusniel/procedural-npc';
import { NpcSystem } from '../src/editor/actors/NpcSystem.js';
import { banditBand } from '../src/editor/actors/BanditBand.js';
import { Combat } from '../src/editor/combat/Combat.js';
import { Vigour } from '../src/editor/combat/Vigour.js';
import { FightingBody, strikeAt } from '../src/editor/people/made/FightingBody.js';
import { MadePeople } from '../src/editor/people/made/MadePeople.js';
import { PlayerVitals } from '../src/editor/player/PlayerVitals.js';
import { resolveExplorationConfig } from '../src/editor/exploration/ExplorationConfig.js';
import { openNpcLibrary as open } from './helpers/npcLibrary.js';
import { parts, wardrobe } from './helpers/people.js';

const read = (file) => yaml.load(readFileSync(file, 'utf8'));
const settings = { ...resolveExplorationConfig(read('config/exploration.yaml')).libraryPeople, towns: ['*'] };
const camp = { id: 9, name: 'Camp', outpost: 'camp', cellX: 1, cellZ: 1, loreRealm: 'grukmar' };
const band = banditBand(camp, { tileSize: 4, worldSeed: 5, spots: null, wardrobe });
const STEP = 0.05;

/** A fight in a camp as `NpcSystem` runs it, its people drawn by the library or as stand-ins. */
async function fight(fighters) {
  const vitals = new PlayerVitals(), blows = [], combat = new Combat({ config: read('config/combat.yaml'), vitals, level: 'normal' });
  combat.blow = (harm, by) => blows.push({ at: Math.round(combat.seconds / STEP), harm, by });
  const made = new MadePeople({ settings: { ...settings, fighters }, wardrobe, renderer: null, open });
  made.ready();
  await made.shop.opened();
  const records = made.covers(camp) ? made.cast(band, { key: 'camp', culture: camp.loreRealm }) : band;
  const terrainView = { getCanonicalHeight: () => 2, floatingOrigin: { toRender: (x, z) => ({ x, z }) } };
  const npcs = new NpcSystem({ scene: new THREE.Scene(), terrainView, combat, assets: { dispose() {} }, people: { open: async () => ({ parts, wardrobe }), wardrobe }, made, farAnimationLod: false, sharedClips: false, animationTelemetry: false });
  for (let turn = 0; turn < 12; turn += 1) { npcs.setManifest(records); await Promise.all([...npcs.pending.values()]); }
  const camera = new THREE.PerspectiveCamera(), stranger = { x: 4, y: 2, z: -4 };
  return { npcs, combat, blows, records, made, step: () => { combat.update(STEP); npcs.update(STEP, camera, stranger); } };
}

test('a camp is drawn by the library, or by stand-ins where that is switched off', async () => {
  const on = await fight(true), off = await fight(false);
  assert.ok(on.records.length >= 4 && on.records.every(({ made }) => made));
  assert.ok(on.records.every(({ made: { plan, body }, trade }) => plan.bodies[body].context.profession === trade), 'in the clothes of outlaws');
  assert.ok(off.records.every(({ made }) => !made));
  assert.ok(!on.made.covers({ name: 'Ruin', outpost: 'ruin' }));
  assert.deepEqual(on.records.map(({ id, hostile, x, z }) => ({ id, hostile, x, z })), band.map(({ id, hostile, x, z }) => ({ id, hostile, x, z })));
  const life = ({ npcs }) => [...npcs.foes()].map(({ record, vigour }) => [record.id, vigour.left]);
  assert.deepEqual(life(on), life(off));
  on.npcs.dispose(); off.npcs.dispose();
});

test('blows land when the round says, with the arm at its furthest, and those slain lie down, sink and stay dead', async () => {
  const { npcs, combat, blows, records, step } = await fight(true), seen = new Set();
  for (let at = 0; at < 12 / STEP; at += 1) {
    const before = blows.length;
    step();
    for (const { walker: { figure } } of npcs.entries.values()) seen.add(figure.doing);
    if (blows.length > before) {
      const striking = [...npcs.entries.values()].filter(({ walker: { figure } }) => figure.doing === 'strike' && figure.phase >= BLOW.lands - 1e-9);
      assert.ok(striking.length > 0, 'a blow was felt that nobody was seen to strike');
    }
  }
  assert.ok(blows.length > 2 && seen.has('strike'), [...seen].join());

  const [foe] = npcs.foes(), { figure } = foe.walker, { yaw } = figure;
  foe.vigour.hurt(1);
  foe.swing = 0.45;
  step();
  assert.equal(figure.doing, 'hurt');
  foe.vigour.hurt(1e6);
  step();
  assert.equal(figure.doing, 'fall');
  assert.ok(Math.abs(Math.atan2(Math.sin(figure.yaw - yaw), Math.cos(figure.yaw - yaw))) < 1);
  for (let at = 0; at < 3 / STEP; at += 1) step();
  assert.ok(figure.done);
  assert.equal(figure.y, 2);
  const { lies } = combat.config.foes;
  while (foe.vigour.fallen < lies + 1) step();
  assert.ok(figure.y < 1.9, 'the body goes into the ground');
  while (npcs.entries.has(foe.record.id)) step();
  assert.ok(combat.isBuried(foe.record.id));
  npcs.setManifest(records);
  assert.ok(!npcs.entries.has(foe.record.id) && !npcs.pending.has(foe.record.id));
  npcs.dispose();
});

test('the round of a blow runs through the strike of the library without a jump', () => {
  assert.ok(Math.abs(strikeAt(0.88, BLOW) - BLOW.drawn) < 1e-9);
  assert.ok(Math.abs(strikeAt(1 - 1e-9, BLOW) - BLOW.lands) < 1e-6);
  assert.equal(strikeAt(0, BLOW), BLOW.lands);
  assert.equal(strikeAt(0.5, BLOW), 0);
  for (let round = 0; round < 1; round += 0.01) {
    const by = (strikeAt((round + 0.01) % 1, BLOW) - strikeAt(round, BLOW) + 1) % 1;
    assert.ok(by >= -1e-9 && by < 0.05 || by > 1 - 1e-9, `${round}: ${by}`);
  }
});

test('a hit is seen on who stands and briefly on who runs, and never hides a blow on its way', () => {
  const figure = { doing: 'idle', done: false, y: 0, play(clip) { this.doing = clip; }, pose(clip, phase) { this.doing = clip; this.phase = phase; } };
  const vigour = new Vigour(10, { provoked: 5, heals: 0 }), body = new FightingBody(figure, 2, BLOW);
  const show = (swing, moving = false) => body.show({ swing, struck: vigour.struck, fallen: 0, shown: 1 }, moving);
  assert.equal(show(null), false);
  vigour.hurt(1);
  assert.ok(show(null, true));
  assert.equal(figure.doing, 'hurt');
  vigour.pass(0.2);
  assert.ok(show(null, true));
  vigour.pass(0.2);
  assert.equal(show(null, true), false, 'they run on');
  figure.doing = 'walk';
  vigour.hurt(1);
  assert.ok(show(0.95));
  assert.equal(figure.doing, 'strike');
});
