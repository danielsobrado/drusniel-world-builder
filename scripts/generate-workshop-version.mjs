#!/usr/bin/env node
/**
 * Names the state of the towns' building generator, for the keys of the mesh cache: a hash of everything
 * `settlementGenerator.js` makes its meshes from. A house stored by an older generator is then never shown.
 *
 * npm run generate:workshop-version   (--check fails if stale)
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { hashGenerators } from './lib/generator-hash.mjs';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const OUTPUT = 'src/editor/workshop/workshopVersion.generated.js';
/** The mesh data alone: how it is asked for, stored and drawn changes no mesh. */
const ENTRIES = ['src/editor/world/settlements/view/SettlementMeshData.js'];
/** Packages that shape a mesh. The rest of the lock has no part in it. */
const PACKAGES = ['three', 'polygon-clipping', 'straight-skeleton'];

function filesUnder(directory) {
  return fs.readdirSync(path.join(rootDir, directory), { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile())
    .map((entry) => path.relative(rootDir, path.join(entry.parentPath, entry.name)).split(path.sep).join('/'));
}

export function moduleText(read = (name) => fs.readFileSync(path.join(rootDir, name), 'utf8')) {
  const names = [...filesUnder('src'), ...filesUnder('config')].filter((name) => name !== OUTPUT);
  const { packages } = JSON.parse(read('package-lock.json'));
  const versions = PACKAGES.map((name) => `${name}@${packages[`node_modules/${name}`].version}`);
  // Windows may check the files out with other line ends.
  const code = hashGenerators(names, (name) => read(name).replaceAll('\r\n', '\n'), ENTRIES, () => false);
  const version = createHash('sha256').update(JSON.stringify([code, versions])).digest('hex').slice(0, 16);
  return `// Made by scripts/generate-workshop-version.mjs from the generator's own source. Do not edit.
/** Changes with whatever can change a building's mesh, so that none from an older generator is shown. */
export const WORKSHOP_VERSION = '${version}';
`;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const text = moduleText(), file = path.join(rootDir, OUTPUT);
  if (!process.argv.includes('--check')) fs.writeFileSync(file, text);
  else if (fs.readFileSync(file, 'utf8').replaceAll('\r\n', '\n') !== text) {
    console.error(`${OUTPUT} is stale: run npm run generate:workshop-version`);
    process.exit(1);
  }
}
