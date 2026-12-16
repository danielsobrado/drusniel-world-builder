import { learnLakes } from '../../water/GeneratorLakes.js';
import { resolveWaterDomainConfig } from '../../water/WaterConfig.js';
import { AzgaarMacroWorldGenerator } from '../AzgaarMacroWorldGenerator.js';
import { serializeSettlementRegistry } from './SettlementRegistry.js';

/**
 * Where the towns of an imported map stand, worked out from the same land and lakes as in the running world.
 *
 * @param {object} source
 * @param {object} metadata the world's generator metadata
 */
export function sourceSettlementRegistry(source, metadata) {
  const generator = new AzgaarMacroWorldGenerator(source, metadata);
  learnLakes(generator, resolveWaterDomainConfig(metadata.waterDomain));
  return serializeSettlementRegistry(generator.ensureSettlementField(), generator.settlementRegistryKey);
}
