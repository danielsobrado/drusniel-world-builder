import assert from 'node:assert/strict';
import { existsSync, globSync, readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { LAB_ENTRIES } from '../scripts/lib/lab-entries.mjs';

/** The labs from their packages alone: when one of these fails, look at the lab and its pin before the game. */
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const json = (file) => JSON.parse(readFileSync(path.join(root, file), 'utf8'));
const { dependencies } = json('package.json'), { packages } = json('package-lock.json');
const pins = Object.entries(dependencies).filter(([, source]) => source.startsWith('github:'));

test('every lab is pinned by a full commit, and the lock holds that commit', () => {
  assert.ok(pins.length >= 5);
  for (const [name, source] of pins) {
    const [, commit] = source.split('#');
    assert.match(commit ?? '', /^[0-9a-f]{40}$/, `${name} needs the full hash of a commit`);
    assert.ok(packages[`node_modules/${name}`].resolved.endsWith(`#${commit}`), `${name} is locked at another commit`);
    assert.equal(packages[''].dependencies[name], source);
  }
});

test('three.js is installed once', () => {
  assert.deepEqual(globSync('node_modules/**/three/package.json', { cwd: root }).filter((file) => json(file).name === 'three'),
    [path.join('node_modules', 'three', 'package.json')]);
});

test('every entry a worker reaches exists in its package', () => {
  for (const entry of LAB_ENTRIES) {
    const [scope, name, ...rest] = entry.split('/'), folder = path.join('node_modules', scope, name);
    const target = json(path.join(folder, 'package.json')).exports[`./${rest.join('/')}`.replace(/\/$/, '')];
    assert.ok(target, `${entry} is not exported`);
    assert.ok(existsSync(path.join(root, folder, typeof target === 'string' ? target : target.import)), `${entry} was not built`);
  }
});

test('Stones makes a stone', async () => {
  const { generateStone, STONE_ARCHETYPE_IDS } = await import('@drusniel/procedural-stone');
  const { mesh } = generateStone({ archetype: STONE_ARCHETYPE_IDS[0], seed: 1 });
  assert.ok(mesh.indices.length >= 3 && mesh.positions.every(Number.isFinite));
});

test('Houses builds a house for a street', async () => {
  const { generateHouse, normalizeHouseRecipe } = await import('@drusniel/procedural-house');
  const { stats } = generateHouse(normalizeHouseRecipe({ archetype: 'house', variant: 'cottage', width: 8, depth: 7, height: 5, seed: 7 }), { level: 'street' });
  assert.ok(stats.triangles > 1000);
});

test('Population Simulator knows how the game is told of its people', async () => {
  const { GAME_EXPORT_SCHEMA, SimulationHost } = await import('@drusniel/population-simulator');
  assert.equal(GAME_EXPORT_SCHEMA, 'drusniel-world-sim-game-export');
  assert.equal(typeof new SimulationHost().outlaws, 'function');
});

test('NPCs resolves a person', async () => {
  const { normalizeNpcRecipe, resolveNpc } = await import('@drusniel/procedural-npc');
  assert.ok(resolveNpc(normalizeNpcRecipe({ npcId: 'smoke' })).body.height > 0.8);
});

test('Textures knows its presets', async () => {
  // Baking one needs a GPU.
  const [{ ProceduralMaterial }, { surfacePreset }] = await Promise.all([import('procedural-texture-lab'), import('procedural-texture-lab/surface')]);
  assert.equal(typeof ProceduralMaterial, 'function');
  assert.equal(surfacePreset('brick-english').family, 'masonry');
});
