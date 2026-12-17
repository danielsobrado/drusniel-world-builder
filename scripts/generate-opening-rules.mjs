#!/usr/bin/env node
/**
 * Compiles config/opening-rules.yaml to plain data a terrain worker or `node --test` can import,
 * where `?compiled` YAML does not load.
 *
 * npm run generate:opening-rules   (--check fails if stale)
 */
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import yaml from 'js-yaml';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SOURCE = path.join(rootDir, 'config/opening-rules.yaml');
const OUTPUT = path.join(rootDir, 'src/editor/architecture/OpeningRules.generated.js');
const SIZES = { door: ['width', 'height', 'ahead', 'threshold'], window: ['width', 'height', 'ahead', 'sill'] };

/** @param {object} rules `openings` of config/opening-rules.yaml */
export function checkRules(rules) {
  for (const [kind, names] of Object.entries(SIZES)) {
    for (const name of names) if (!(rules[kind]?.[name] > 0)) throw new Error(`openings.${kind}.${name} needs metres above zero`);
  }
  for (const name of ['apart', 'edge']) if (!(rules[name] >= 0)) throw new Error(`openings.${name} needs metres`);
  for (const name of ['sizes', 'up', 'along']) if (!rules.fit?.[name]?.length) throw new Error(`openings.fit.${name} needs at least one step`);
  return rules;
}

export function moduleText(source) {
  const rules = checkRules(yaml.load(source).openings);
  const key = createHash('sha256').update(JSON.stringify(rules)).digest('hex').slice(0, 8);
  return `// Generated from config/opening-rules.yaml by scripts/generate-opening-rules.mjs. Do not edit.
/** Changes with the rules, so stored town plans made under others are not reused. */
export const OPENING_RULES_KEY = '${key}';
export const OPENING_RULES = Object.freeze(${JSON.stringify(rules, null, 2)});
`;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const text = moduleText(fs.readFileSync(SOURCE, 'utf8'));
  if (!process.argv.includes('--check')) fs.writeFileSync(OUTPUT, text);
  else if (fs.readFileSync(OUTPUT, 'utf8').replaceAll('\r\n', '\n') !== text) {
    console.error('OpeningRules.generated.js is stale: run npm run generate:opening-rules');
    process.exit(1);
  }
}
