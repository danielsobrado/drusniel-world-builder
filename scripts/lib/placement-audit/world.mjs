import { readFileSync } from 'node:fs';
import yaml from 'js-yaml';
import * as THREE from 'three/webgpu';
import { applyWorldScaleConfig } from '../../../src/config/WorldScaleConfig.js';
import { importAzgaarFullJson } from '../../../src/editor/import/AzgaarJsonImporter.js';
import { applyWaterDomainConfig } from '../../../src/editor/water/WaterConfig.js';
import { InfiniteWorldStore } from '../../../src/editor/world/InfiniteWorldStore.js';
import { resolveMountainProfiles } from '../../../src/editor/world/mountains/MountainProfiles.js';
import { registerArchitectureGrammarConfig } from '../../../src/editor/world/settlements/SettlementArchitectureGrammar.js';
import { createWorldGenerator } from '../../../src/editor/world/WorldGeneratorFactory.js';

const MAP = 'maps/Astalor Full 2026-07-23-20-37.json';
const load = path => yaml.load(readFileSync(path, 'utf8'));

/** A real map as the game builds it, with no browser: its generator, its towns and a terrain view to place things on. */
export function auditWorld() {
  const config = load('editor.config.yaml');
  applyWorldScaleConfig(config, load('config/world-scale.yaml'));
  applyWaterDomainConfig(config, load('config/water-domain.yaml'));
  config.import.azgaarGuidance = load('config/azgaar-guidance.yaml');
  config.import.mountainProfiles = resolveMountainProfiles(load('config/mountain-profiles.yaml'));
  config.settlementArchitectureGrammar = registerArchitectureGrammarConfig(load('config/settlement-architecture-grammar.yaml'));
  const { world } = importAzgaarFullJson(JSON.parse(readFileSync(MAP, 'utf8')), config);
  const generator = createWorldGenerator(world.generator, world.baseTerrain);
  const { tileSize, chunkSize } = world;
  const worldStore = new InfiniteWorldStore({ chunkSize, tileSize, generator });
  const terrainView = {
    worldStore, chunkWorldSize: tileSize * chunkSize, scene: new THREE.Scene(), slots: [],
    tileMap: { get: (x, z) => worldStore.getTile(x, z) },
    getCanonicalHeight: (x, z) => worldStore.sampleHeight(x / tileSize, -z / tileSize),
  };
  return { world, generator, field: generator.ensureSettlementField(), tileSize, worldStore, terrainView, surface: config.stylizedSurface };
}

/** Counts of each fault, with a few places to go and look at. */
export class Tally {
  #counts = new Map();

  add(what, where) {
    const entry = this.#counts.get(what) ?? { total: 0, examples: [] };
    entry.total += 1;
    if (entry.examples.length < 4) entry.examples.push(where);
    this.#counts.set(what, entry);
  }

  total(what) { return this.#counts.get(what)?.total ?? 0; }

  print(list) {
    for (const [what, { total, examples }] of [...this.#counts].sort()) {
      console.log(`${String(total).padStart(8)}  ${what}${list ? `   ${examples.join('  ')}` : ''}`);
    }
  }
}
