#!/usr/bin/env node
/**
 * Writes every pooled settlement recipe, with the places of its doors and windows, as the fixture that
 * the House library is tested against (houses:tests/fixtures/world-builder-recipes.json).
 *
 * The recipes are the game's own, normalised first: the raw ones carry notes for the planner. Places are
 * those of the built mesh with its doors shut, in the mesh's frame and in metres.
 *
 * Usage: npm run export:house-style-recipes -- --out <file>
 * Commit the game first: the file names the commit that it was made from.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { SETTLEMENT_BUILDINGS, buildingRecipe, poolKey } from '../src/editor/world/settlements/SettlementBuildingCatalog.js';
import { SETTLEMENT_STYLES } from '../src/editor/world/settlements/SettlementProfile.js';
import { normalizeProceduralRecipe } from '../src/editor/workshop/ProceduralAssetStore.js';
import { createProceduralWorkshopComponentParts } from '../src/editor/workshop/ProceduralWorkshopComponentParts.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { values: { out } } = parseArgs({ options: { out: { type: 'string' } } });
if (!out) throw new Error('Say where to write: npm run export:house-style-recipes -- --out <file>');

const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
if (git('status', '--porcelain', '--', 'src', 'config')) throw new Error('src or config has changes that are not committed, so no commit describes these recipes.');

const round = (value) => Math.round(value * 1000) / 1000;
/** What the workshop makes itself from a recipe: forms, downloads and loose stone are built elsewhere. */
const WORKSHOP = new Set(['house', 'prop', 'wall', 'gatehouse', 'tower', 'square-tower', 'manor']);

function openings(recipe) {
  const { openDoorId: _open, ...shut } = recipe;
  const parts = createProceduralWorkshopComponentParts(shut);
  for (const { geometry } of parts) geometry.dispose();
  return parts.components.filter(({ kind }) => kind === 'door' || kind === 'window').map(({ id, kind, pivot, frameYaw = 0, attachmentSize }) => ({
    id, kind, at: pivot.map(round), yaw: round(frameYaw), size: attachmentSize.slice(0, 2).map(round),
  }));
}

const lines = [];
for (const style of SETTLEMENT_STYLES) for (const [kind, entries] of Object.entries(SETTLEMENT_BUILDINGS)) entries.forEach((entry, variant) => {
  if (!WORKSHOP.has(entry.archetype)) return;
  const recipe = normalizeProceduralRecipe(buildingRecipe(style, kind, variant));
  lines.push(JSON.stringify({ key: poolKey(style.key, kind, variant), recipe, openings: entry.archetype === 'house' ? openings(recipe) : [] }));
});
const header = { source: 'drusniel-world-builder', commit: git('rev-parse', 'HEAD'), script: 'scripts/export-house-style-recipes.mjs' };
fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
fs.writeFileSync(out, `{\n"header": ${JSON.stringify(header)},\n"recipes": [\n${lines.join(',\n')}\n]\n}\n`);
console.log(`${lines.length} recipes at ${header.commit.slice(0, 8)} written to ${out}`);
