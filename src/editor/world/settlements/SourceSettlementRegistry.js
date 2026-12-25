import { learnLakes } from '../../water/GeneratorLakes.js';
import { learnValleys } from '../../water/GeneratorValleys.js';
import { resolveWaterDomainConfig } from '../../water/WaterConfig.js';
import { AzgaarMacroWorldGenerator } from '../AzgaarMacroWorldGenerator.js';
import { serializeSettlementRegistry } from './SettlementRegistry.js';

/**
 * Where the towns of an imported map stand, worked out from the same land, lakes and river valleys as in the running world.
 *
 * @param {object} source
 * @param {object} metadata the world's generator metadata
 */
export function sourceSettlementRegistry(source, metadata) {
  const generator = new AzgaarMacroWorldGenerator(source, metadata);
  const water = resolveWaterDomainConfig(metadata.waterDomain);
  learnLakes(generator, water);
  learnValleys(generator, water);
  return serializeSettlementRegistry(generator.ensureSettlementField(), generator.settlementRegistryKey);
}
