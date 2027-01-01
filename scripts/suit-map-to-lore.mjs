/** Writes the map of maps/ as the lore tells it: `npm run map:lore`. `--check` only says whether the files are current. */
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import yaml from 'js-yaml';
import { suitAzgaarFile, suitMapToLore } from './lib/map-lore.mjs';

const lore = yaml.load(readFileSync('config/map-lore.yaml', 'utf8'));
const original = (file) => execFileSync('git', ['show', `${lore.source}:maps/${file}`], { encoding: 'utf8', maxBuffer: 2 ** 27 });
const source = original(lore.map), before = JSON.parse(source), after = suitMapToLore(JSON.parse(source), lore);
const files = { [lore.map]: JSON.stringify(after), [lore.azgaar]: suitAzgaarFile(original(lore.azgaar), before, after) };
for (const [file, text] of Object.entries(files)) {
  if (!process.argv.includes('--check')) writeFileSync(`maps/${file}`, text);
  else if (readFileSync(`maps/${file}`, 'utf8') !== text) throw new Error(`maps/${file} is out of date. Run npm run map:lore.`);
}
const names = before.biomesData.name, count = {};
for (const { h, state, biome } of after.pack.cells) if (h >= 20) ((count[after.pack.states[state].name] ??= {})[names[biome]] ??= 0, count[after.pack.states[state].name][names[biome]] += 1);
console.table(count);
