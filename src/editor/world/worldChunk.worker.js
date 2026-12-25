import { bakeTerrainMaterialPage } from '../materials/TerrainMaterialBakeCpu.js';
import { sampleTableBuffers } from './PreparedSampleTable.js';
import { generatePreparedPlacementChunk } from './PreparedPlacementChunk.js';
import { generateBaseWorldChunk } from './generateWorldChunk.js';
import { sampleHeightVertices } from './HeightVertices.js';
import { createWorldGenerator } from './WorldGeneratorFactory.js';
import { generateSettlementPlan, generateSettlementRegistry } from './settlements/SettlementPlanRequest.js';
import { SettlementPlanPortAuthority, SettlementPlanPortClient } from './settlements/SettlementPlanPorts.js';
import { getSurfaceMaskSearchRadius } from './ChunkRenderPixels.js';
import { installPreparedWaterTerrain } from '../water/PreparedWaterTerrain.js';

let baseTerrain = null;
let worldGenerator = null;
let generatorMetadata = null;
let waterPreparation = null;
let configurationRevision = 0;

function assertCurrent(revision) {
  if (revision !== configurationRevision) {
    throw Object.assign(new Error('World worker configuration superseded.'), { code: 'world_configuration_superseded' });
  }
}
const planClient = new SettlementPlanPortClient();
const planAuthority = new SettlementPlanPortAuthority(ensureGenerator,
  () => self.postMessage({ type: 'settlement-plan-generated', revision: configurationRevision }));

function ensureGenerator(metadata) {
  if (!worldGenerator || JSON.stringify(generatorMetadata) !== JSON.stringify(metadata)) {
    generatorMetadata = metadata;
    if (waterPreparation && baseTerrain) installPreparedWaterTerrain(baseTerrain, metadata, waterPreparation);
    worldGenerator = createWorldGenerator(metadata, baseTerrain);
  }
  return worldGenerator;
}

async function preparePlans(generator, request, revision) {
  if (!request.sharedSettlementPlans) return;
  const field = generator.ensureSettlementField?.();
  if (!field) return;
  field.requirePreparedPlans = true;
  if (request.heightVertices) {
    // Far points name the towns they touch by asking for them.
    field.planCache.pin(request, request.settlementPins = new Set());
    return;
  }
  const margin = Math.max(2, getSurfaceMaskSearchRadius(request.surfaceMaskConfig?.blendCells ?? 1,
    request.surfaceMaskConfig?.tileSize ?? 2, request.surfaceMaskConfig?.environment ?? null),
    ...(request.placementSamplingConfig?.targets ?? []).map(target => Math.ceil(target.maxCells) + 1));
  const centerX = (request.chunkX + .5) * request.chunkSize, centerZ = (request.chunkZ + .5) * request.chunkSize;
  const radius = (request.chunkSize / 2 + margin) * Math.SQRT2;
  const entries = field.entriesNear(centerX, centerZ, radius);
  request.settlementPins = new Set(entries.map(({ entry }) => entry.settlement.id));
  field.planCache.pin(request, request.settlementPins);
  for (const { entry } of entries) {
    assertCurrent(revision);
    if (entry.plan === undefined) await planClient.prepare(generator, request.generator, entry.settlement.id);
  }
}

async function generatePage(generator, request, revision) {
  try {
    await preparePlans(generator, request, revision);
    for (;;) {
      assertCurrent(revision);
      try {
        if (request.heightVertices) return sampleHeightVertices(request, generator);
        return request.placementSamplingConfig ? generatePreparedPlacementChunk(request, generator)
          : generateBaseWorldChunk({ ...request, worldGenerator: generator });
      } catch (error) {
        // Ecology can sample beyond the mask halo. Resolve that exact missing
        // plan through the authority rather than silently planning it again.
        if (!request.sharedSettlementPlans || error.code !== 'settlement_plan_required') throw error;
        request.settlementPins.add(error.settlementId);
        await planClient.prepare(generator, request.generator, error.settlementId);
      }
    }
  } finally {
    generator.settlementField?.planCache.release(request);
  }
}

self.addEventListener('message', async (event) => {
  if (event.data?.type === 'configure') {
    configurationRevision = event.data.revision;
    planClient.disconnect();
    planAuthority.reset(configurationRevision);
    baseTerrain = event.data.baseTerrain ?? null;
    waterPreparation = event.data.waterPreparation ?? null;
    if (waterPreparation && generatorMetadata && baseTerrain) installPreparedWaterTerrain(baseTerrain, generatorMetadata, waterPreparation);
    worldGenerator = generatorMetadata
      ? createWorldGenerator(generatorMetadata, baseTerrain)
      : null;
    return;
  }
  if (event.data?.type === 'connect-settlement-plan-authority') {
    planAuthority.connect(event.data.port, event.data.revision); return;
  }
  if (event.data?.type === 'connect-settlement-plans') {
    planClient.connect(event.data.port, event.data.revision); return;
  }
  if (event.data?.type === 'settlement-authority-unavailable') {
    planClient.disconnect('Settlement plan authority is unavailable.'); return;
  }
  const { id, request } = event.data ?? {};
  const revision = configurationRevision;
  try {
    if (request.materialBakeRequest) {
      const page = await bakeTerrainMaterialPage(request.materialBakeRequest);
      assertCurrent(revision);
      self.postMessage({ id, page }, Object.values(page.value.channels).map(channel => channel.buffer));
      return;
    }
    if (request.sourcePreparation) {
      const { metadata, source } = request.sourcePreparation;
      self.postMessage({ id, page: createWorldGenerator(metadata, source).prepareWaterTerrain() });
      return;
    }
    const generator = ensureGenerator(request.generator);
    if (request.settlementPlanId !== null && request.settlementPlanId !== undefined) {
      const missing = generator.ensureSettlementField()?.findById(request.settlementPlanId)?.plan === undefined;
      const page = generateSettlementPlan(generator, request.settlementPlanId);
      if (missing) self.postMessage({ type: 'settlement-plan-generated', revision });
      self.postMessage({ id, page }, [page.skyline.positions.buffer, page.skyline.colors.buffer,
        page.skyline.normals.buffer, page.skyline.indices.buffer]);
      return;
    }
    if (request.settlementRegistry) {
      self.postMessage({ id, page: generateSettlementRegistry(generator) });
      return;
    }
    const page = await generatePage(generator, request, revision);
    assertCurrent(revision);
    if (request.heightVertices) {
      self.postMessage({ id, page }, [page.heights.buffer]);
      return;
    }
    if (page.canonicalHeights) {
      self.postMessage({ id, page }, [page.tiles.buffer, page.canonicalHeights.buffer,
        ...Object.values(page.fields).map(field => field.distances.buffer),
        ...sampleTableBuffers(page.forestSamples), ...sampleTableBuffers(page.rockNodes)]);
      return;
    }
    const transfer = [
      page.tiles.buffer,
      page.heights.buffer,
      page.waterFieldPixels.buffer,
      page.waterFlowPixels.buffer,
      page.waterAppearancePixels.buffer,
    ];
    if (page.tilePixels?.buffer) {
      transfer.push(page.tilePixels.buffer);
    }
    if (page.surfaceMaskPixels?.buffer) {
      transfer.push(page.surfaceMaskPixels.buffer);
    }
    if (page.surfaceMaskTexturePixels?.buffer) {
      transfer.push(page.surfaceMaskTexturePixels.buffer);
    }
    if (page.snowBiomeCover?.buffer) {
      transfer.push(page.snowBiomeCover.buffer);
    }
    if (page.envField?.buffer) {
      transfer.push(page.envField.buffer);
    }
    if (page.aridEcotone?.buffer) {
      transfer.push(page.aridEcotone.buffer);
    }
    if (page.grassScatter?.base?.buffer) {
      transfer.push(page.grassScatter.base.buffer, page.grassScatter.parameters.buffer);
    }
    if (page.flowerScatter?.base?.buffer) {
      transfer.push(page.flowerScatter.base.buffer, page.flowerScatter.parameters.buffer);
    }
    self.postMessage({ id, page }, transfer);
  } catch (error) {
    self.postMessage({
      id,
      error: { message: error instanceof Error ? error.message : String(error),
        code: error?.code, retryable: error?.retryable === true },
    });
  } finally {
    if (revision === configurationRevision && worldGenerator?.settlementField?.planCache) {
      self.postMessage({ type: 'settlement-plan-cache', revision,
        status: worldGenerator.settlementField.planCache.getStatus() });
    }
  }
});
