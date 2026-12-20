import fs from 'node:fs';
import path from 'node:path';
import yaml from 'js-yaml';
import { AZGAAR_STANDARD_BIOMES } from '../../../src/editor/AzgaarBiomeCatalog.js';

const BIOME_NAMES = new Map(AZGAAR_STANDARD_BIOMES.map((biome) => [biome.tileId, biome.name]));
const GLB_LITERAL = /['"`](\/?(?:public\/)?assets\/[\w./-]+\.glb)['"`]/g;

const biomeName = (tileId) => BIOME_NAMES.get(tileId) ?? `terrain ${tileId}`;
const publicPath = (scene) => `public/${scene.replace(/^\/+/, '').replace(/^public\//, '')}`;

function listFiles(directory, extensions, found = []) {
  if (!fs.existsSync(directory)) return found;
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) listFiles(full, extensions, found);
    else if (extensions.some((extension) => entry.name.endsWith(extension))) found.push(full);
  }
  return found;
}

/** Every `scene:` row in a configuration tree, with its key path and the biomes it is limited to. */
function sceneRows(node, keyPath, rows) {
  if (Array.isArray(node)) {
    node.forEach((item, index) => sceneRows(item, `${keyPath}[${item?.id ?? index}]`, rows));
  } else if (node && typeof node === 'object') {
    if (typeof node.scene === 'string' && node.scene.endsWith('.glb')) {
      rows.push({ scene: node.scene, use: keyPath, tileIds: Array.isArray(node.tileIds) ? node.tileIds : null });
    }
    for (const [key, value] of Object.entries(node)) {
      if (key !== 'scene') sceneRows(value, keyPath ? `${keyPath}.${key}` : key, rows);
    }
  }
  return rows;
}

/**
 * Where each published GLB is used: the configuration rows that draw it (with
 * their biomes) and the source files that name it.
 */
export function readUsage(root) {
  const usage = new Map();
  const entry = (file) => {
    if (!usage.has(file)) usage.set(file, { usedBy: new Set(), biomes: new Set(), anyBiome: false });
    return usage.get(file);
  };
  const configFiles = [path.join(root, 'editor.config.yaml'), ...listFiles(path.join(root, 'config'), ['.yaml', '.yml'])];
  for (const file of configFiles) {
    const relative = path.relative(root, file).replaceAll('\\', '/');
    let document;
    try { document = yaml.load(fs.readFileSync(file, 'utf8')); } catch { continue; }
    for (const row of sceneRows(document, '', [])) {
      const target = entry(publicPath(row.scene));
      target.usedBy.add(`${relative}: ${row.use}`);
      if (row.tileIds) row.tileIds.forEach((id) => target.biomes.add(biomeName(id)));
      else target.anyBiome = true;
    }
  }
  for (const file of listFiles(path.join(root, 'src'), ['.js', '.mjs'])) {
    const relative = path.relative(root, file).replaceAll('\\', '/');
    for (const [, literal] of fs.readFileSync(file, 'utf8').matchAll(GLB_LITERAL)) {
      entry(publicPath(literal)).usedBy.add(relative);
    }
  }
  return usage;
}
