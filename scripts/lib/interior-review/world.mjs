import { readFileSync } from 'node:fs';
import yaml from 'js-yaml';
import { applyWorldScaleConfig } from '../../../src/config/WorldScaleConfig.js';
import { registerSettlementVisualQualityConfig } from '../../../src/config/SettlementVisualQualityConfig.js';
import { SettlementCollisionProvider } from '../../../src/editor/collision/providers/SettlementCollisionProvider.js';
import { importAzgaarFullJson } from '../../../src/editor/import/AzgaarJsonImporter.js';
import { applyWaterDomainConfig } from '../../../src/editor/water/WaterConfig.js';
import { InfiniteWorldStore } from '../../../src/editor/world/InfiniteWorldStore.js';
import { createWorldGenerator } from '../../../src/editor/world/WorldGeneratorFactory.js';
import { resolveMountainProfiles } from '../../../src/editor/world/mountains/MountainProfiles.js';
import { registerArchitectureGrammarConfig } from '../../../src/editor/world/settlements/SettlementArchitectureGrammar.js';
import { dressingFor } from '../../../src/editor/world/settlements/surfaces/SettlementDressing.js';
import { planToWorld } from '../../../src/editor/world/settlements/view/SettlementPlacements.js';
import { enterableIndex } from './route.mjs';

export function reviewWorld() {
  const inputs = [];
  function load(path) {
    inputs.push(path);
    return yaml.load(readFileSync(path, 'utf8'));
  }
  const fixture = load('config/qa/interior-review.yaml');
  const config = load('editor.config.yaml');
  const capsule = load('config/collision.yaml').player;
  applyWorldScaleConfig(config, load('config/world-scale.yaml'));
  applyWaterDomainConfig(config, load('config/water-domain.yaml'));
  config.import.azgaarGuidance = load('config/azgaar-guidance.yaml');
  config.import.mountainProfiles = resolveMountainProfiles(load('config/mountain-profiles.yaml'));
  config.settlementArchitectureGrammar = registerArchitectureGrammarConfig(load('config/settlement-architecture-grammar.yaml'));
  registerSettlementVisualQualityConfig(load('config/settlement-visual-quality.yaml'));

  const map = JSON.parse(readFileSync(fixture.map, 'utf8'));
  const { world } = importAzgaarFullJson(map, config);
  const generator = createWorldGenerator(world.generator, world.baseTerrain);
  const field = generator.ensureSettlementField();
  const entry = field.findById(fixture.burgId);
  if (entry?.settlement.name !== fixture.name) throw new Error('Review settlement changed');
  const { settlement } = entry;
  const { plan } = field.ensurePlan(entry);
  for (const room of fixture.rooms) room.index = enterableIndex(room, plan.buildings, capsule);
  const { style, hasRegionalIdentity, recipe } = plan.profile;
  const dressing = dressingFor(settlement, style, hasRegionalIdentity ? recipe?.architecture?.dressingPreference : null);
  const tileSize = field.tileSize;
  const chunkSize = world.chunkSize;
  const worldStore = new InfiniteWorldStore({ chunkSize, tileSize, generator });
  const provider = new SettlementCollisionProvider({ terrainView: { worldStore }, chunkWorldSize: tileSize * chunkSize });
  const getHeight = (x, z) => worldStore.sampleHeight(x / tileSize, -z / tileSize);
  const town = {
    map: fixture.map, azgaarSeed: map.info.seed, worldSeed: world.generator.seed, tileSize,
    burgId: settlement.id, name: settlement.name, centre: planToWorld(settlement, tileSize, 0, 0),
    style: style.key, dressing: dressing.key, materials: { timber: dressing.timber, stone: dressing.stone, plaster: dressing.plaster },
  };
  return { town, settlement, plan, fixture, config, capsule, provider, getHeight, inputs: [...inputs, fixture.map] };
}
