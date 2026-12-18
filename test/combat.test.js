import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import * as THREE from 'three';
import yaml from 'js-yaml';
import { Combat } from '../src/editor/combat/Combat.js';
import { DIFFICULTY_EVENT, readDifficulty, writeDifficulty } from '../src/editor/combat/DifficultyPreference.js';
import { reachOf } from '../src/editor/combat/spellShapes.js';
import { lungeAt, swing } from '../src/editor/combat/swing.js';
import { PlayerVitals } from '../src/editor/player/PlayerVitals.js';
import { createGrimoireCaster } from '../src/editor/spells/grimoire/createGrimoireCaster.js';
import { GRIMOIRE_SPELLS } from '../src/editor/spells/grimoire/grimoireCatalog.js';

const config = yaml.load(readFileSync('config/combat.yaml', 'utf8'));
const STEP = 1 / 30;

const setup = (level = 'normal', change = () => {}) => {
  const own = structuredClone(config);
  change(own);
  const vitals = new PlayerVitals(), seen = { foes: [], blows: [] };
  const combat = new Combat({ config: own, vitals, level, onFoeHurt: (foe) => seen.foes.push(foe), onPlayerHurt: (blow) => seen.blows.push(blow) });
  return { combat, vitals, seen };
};
const foeAt = (combat, x, z, life = 100) => ({ name: 'Wolf', position: { x, y: 0, z }, radius: 0.5, height: 0.8, vigour: combat.vigour(life) });
/** Cast from the origin toward +z at somebody `far` metres off. */
const context = (far = 10) => ({ origin: { x: 0, y: 1.2, z: 0.5 }, target: { x: 0, y: 0, z: far }, caster: { x: 0, y: 0, z: 0 }, direction: { x: 0, y: 0, z: 1 }, forward: { x: 0, y: 0, z: 1 }, right: { x: 1, y: 0, z: 0 } });
const pass = (combat, seconds) => { for (let at = 0; at < seconds; at += STEP) combat.update(STEP); };

test('every spell of the dock has its numbers, and a mistake in them is named', () => {
  assert.deepEqual(Object.keys(config.spells.grimoire).sort(), GRIMOIRE_SPELLS.map(({ id }) => id).sort());
  assert.deepEqual(Object.keys(config.spells.elements).sort(), ['air', 'earth', 'fire', 'fireball', 'lightning', 'water']);
  assert.throws(() => setup('normal', ({ spells }) => { delete spells.grimoire.shatter.harm; }), /grimoire.shatter needs/);
  assert.throws(() => setup('normal', ({ spells }) => { delete spells.grimoire.moonbeam.every; }), /grimoire.moonbeam lasts/);
});

test('every harmful spell hurts who is aimed at, when its effect lands, and spares who is far aside', () => {
  for (const { id, rangeM } of GRIMOIRE_SPELLS) {
    const { combat } = setup(), spell = config.spells.grimoire[id];
    if (!spell.harm) continue;
    const far = Math.min(8, rangeM || 4), [hit, spared] = [foeAt(combat, 0, far, 1000), foeAt(combat, 40, far, 1000)];
    combat.foes = () => [hit, spared];
    combat.cast('grimoire', id, context(far));
    combat.update(0.001);
    assert.equal(hit.vigour.left, 1000, `${id} hurts before it lands`);
    pass(combat, 12);
    assert.ok(hit.vigour.left < 1000, `${id} does nothing`);
    assert.equal(spared.vigour.left, 1000, id);
    const left = hit.vigour.left;
    pass(combat, 3);
    assert.ok(hit.vigour.left >= left, `${id} never ends`);
  }
});

test('a burst is weaker at its rim, a cone and a line have an end and a side', () => {
  const { combat } = setup(), { grimoire } = config.spells, at = (x, z) => foeAt(combat, x, z);
  assert.equal(reachOf(grimoire.fireball, context(), at(0, 10)), 1);
  const rim = reachOf(grimoire.fireball, context(), at(6, 10));
  assert.ok(rim > 0.5 && rim < 0.65);
  assert.equal(reachOf(grimoire.coneOfCold, context(), at(0, 25)), 0);
  assert.equal(reachOf(grimoire.coneOfCold, context(), at(8, 6)), 0);
  assert.equal(reachOf(grimoire.coneOfCold, context(), at(0, -3)), 0);
  assert.equal(reachOf(grimoire.sunbeam, context(), at(0, 20)), 0);
  assert.equal(reachOf(grimoire.wallOfFire, context(), at(8, 10)), 1);
  assert.equal(reachOf(grimoire.wallOfFire, context(), at(0, 14)), 0);
});

test('the slain give experience once and stay away until others take their place', () => {
  const { combat, vitals, seen } = setup(), foe = foeAt(combat, 0, 10, 40);
  combat.foes = () => [foe];
  combat.cast('grimoire', 'fireball', context());
  combat.cast('grimoire', 'fireball', context());
  pass(combat, 2);
  assert.ok(foe.vigour.slain && seen.foes.length === 1);
  assert.equal(vitals.xp.total, 10);
  combat.bury('wolf');
  assert.ok(combat.isBuried('wolf') && !combat.isBuried('bear'));
  combat.update(config.foes.returns + 1);
  assert.ok(!combat.isBuried('wolf'));
});

test('a killing is laid to the player by who saw it and what the spell left behind', () => {
  const { combat } = setup(), kept = [], named = (id, z) => ({ ...foeAt(combat, 0, z, 20), record: { id, person: {} } }), foes = [named('npc:1:1', 10), foeAt(combat, 0, 10, 20)];
  combat.slainPeople = { add: (...deed) => kept.push(deed) };
  combat.foes = () => foes;
  combat.witnesses = ({ record }) => [`saw ${record.id}`];
  combat.cast('grimoire', 'fireball', context());
  pass(combat, 2);
  foes.push(named('npc:1:2', 10));
  combat.cast('grimoire', 'shatter', context());
  pass(combat, 2);
  assert.deepEqual(kept, [['npc:1:1', { witnesses: ['saw npc:1:1'], trace: config.spells.grimoire.fireball.trace }], ['npc:1:2', { witnesses: ['saw npc:1:2'], trace: config.evidence.trace }]]);
});

test('difficulty decides what blows and spells do, and who comes at all', () => {
  const lost = {}, dealt = {};
  for (const level of Object.keys(config.difficulty.levels)) {
    const { combat, vitals } = setup(level), foe = foeAt(combat, 0, 10, 1000);
    combat.foes = () => [foe];
    combat.blow(10, 'Wolf');
    combat.cast('grimoire', 'fireball', context());
    pass(combat, 1);
    lost[level] = 1 - vitals.levels.life;
    dealt[level] = 1000 - foe.vigour.left;
  }
  const { peaceful, easy, normal, hard, deadly } = lost;
  assert.ok(peaceful === 0 && easy < normal && normal < hard && hard < deadly);
  assert.ok(Math.abs(normal - 0.1) < 1e-9 && dealt.easy > dealt.normal && dealt.normal > dealt.deadly);
  const fierce = { temper: 'fierce', notice: 10, leash: 30 }, { combat } = setup('peaceful'), vigour = combat.vigour(10);
  vigour.hurt(1);
  assert.equal(combat.roused(fierce, vigour).notice, 0, 'on peaceful not even one that was hit');
  combat.setLevel('hard');
  assert.equal(combat.roused(fierce, vigour).leash, 60);
  assert.equal(combat.roused(fierce, combat.vigour(10)).notice, 12);
  combat.setLevel('nonsense');
  assert.equal(combat.level, combat.config.difficulty.levels.normal);
});

test('the chosen difficulty is kept and told; a broken one is the standard', () => {
  const kept = new Map(), storage = { getItem: (key) => kept.get(key) ?? null, setItem: (key, value) => kept.set(key, value) }, target = new EventTarget(), heard = [];
  target.addEventListener(DIFFICULTY_EVENT, ({ detail }) => heard.push(detail));
  assert.equal(readDifficulty(config.difficulty, storage), 'normal');
  assert.equal(writeDifficulty(config.difficulty, 'hard', { storage, target }), 'hard');
  assert.equal(readDifficulty(config.difficulty, storage), 'hard');
  kept.set(config.difficulty.storageKey, 'constructor');
  assert.equal(readDifficulty(config.difficulty, storage), 'normal');
  assert.equal(readDifficulty(config.difficulty, { getItem() { throw new Error('shut'); } }), 'normal');
  assert.deepEqual(heard, ['hard']);
});

test('a pack takes turns, and a blow is drawn back before it lands', () => {
  const { combat } = setup(), pack = Array.from({ length: 6 }, () => ({})), landed = [];
  for (let at = 0; at < 20; at += STEP) {
    combat.update(STEP);
    for (const wolf of pack) if (swing(wolf, true, 1.4, combat, STEP)) landed.push(at);
  }
  assert.ok(landed.length > 20 && landed.length <= 20 / config.player.between + 1, `${landed.length} blows`);
  assert.ok(lungeAt(0.87) < -0.9 && lungeAt(0.999) > 0.9 && lungeAt(0) === 1 && lungeAt(0.4) === 0);
});

test('wounds close in peace, healing has an end, and who did it is remembered', () => {
  const { combat, vitals } = setup(), vigour = combat.vigour(50);
  vigour.hurt(20);
  vigour.pass(5);
  assert.equal(vigour.left, 30);
  for (let at = 0; at < 40; at += 1) vigour.pass(1);
  assert.equal(vigour.left, 50);
  combat.blow(50, 'Bear');
  assert.equal(vitals.lastHarmBy, 'Bear');
  combat.cast('grimoire', 'cureWounds', context(0));
  pass(combat, 2);
  assert.ok(Math.abs(vitals.levels.life - 0.85) < 1e-9);
  combat.blow(500, 'Bear');
  assert.ok(vitals.dead);
  vitals.heal(1);
  assert.ok(vitals.dead);
});

test('what has been cast keeps its place when the origin moves', () => {
  const { combat } = setup(), foe = foeAt(combat, 100, 110, 1000);
  combat.foes = () => [foe];
  combat.cast('grimoire', 'meteorSwarm', context());
  combat.shiftWorld(-100, -100); // the origin went back, so all else comes forward
  pass(combat, 4);
  assert.ok(foe.vigour.left < 1000);
});

test('a spell aimed at a body comes down on it, not on the ground behind, and never on one behind the caster', () => {
  const { combat } = setup(), foe = foeAt(combat, 0, 12), near = foeAt(combat, 0, -2), camera = new THREE.PerspectiveCamera(), played = [];
  // Third person: the camera stands four metres behind the caster at the origin, looking along +z and a little down.
  camera.position.set(0, 1.4, -4);
  camera.lookAt(0, 0.4, 12);
  const caster = createGrimoireCaster({
    vfx: { play: (recipe, cast) => played.push([recipe, cast]) > 0 }, getCamera: () => camera, groundHeight: () => 0, getCasterFeet: () => ({ x: 0, y: 0, z: 0 }),
    raycastTerrain: () => ({ point: new THREE.Vector3(0, 0, 22) }),
    foeUnder: (ray, from, to) => { const aimed = combat.aimedAt(ray, from, to); return aimed && { position: aimed.foe.position, height: aimed.foe.height }; },
  });
  combat.foes = () => [near];
  assert.equal(caster.cast('fireball').target.z, 22);
  combat.foes = () => [near, foe];
  assert.deepEqual(caster.cast('fireball').target, { x: 0, y: 0, z: 12 });
  const beam = caster.cast('lightningBolt');
  assert.deepEqual(beam.target, { x: 0, y: 0.4, z: 12 });
  combat.cast('grimoire', 'lightningBolt', beam);
  pass(combat, 0.5);
  assert.ok(foe.vigour.left < 100 && near.vigour.left === 100);
  assert.equal(caster.cast('nonsense'), null);
  assert.equal(played.length, 3);
});
