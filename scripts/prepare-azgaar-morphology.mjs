import { readFile, writeFile } from 'node:fs/promises';
import yaml from 'js-yaml';
import { applyWorldScaleConfig } from '../src/config/WorldScaleConfig.js';
import { importAzgaarFullJson } from '../src/editor/import/AzgaarJsonImporter.js';
import { decodeGuidanceField } from '../src/editor/import/AzgaarMacroWorldSource.js';
import { selectMountainRegions } from '../src/editor/world/mountains/SelectMountainRegions.js';
import { applyWaterDomainConfig } from '../src/editor/water/WaterConfig.js';
import { resolveMountainProfiles } from '../src/editor/world/mountains/MountainProfiles.js';
import { prepareAzgaarMorphology } from '../src/editor/world/mountains/PrepareAzgaarMorphology.js';

async function readYaml(path) {
  return yaml.load(await readFile(new URL(path, import.meta.url), 'utf8'));
}

async function main() {
  const [input, output, ...args] = process.argv.slice(2);
  if (!input || !output || !args.length) {
    throw new Error('Usage: node scripts/prepare-azgaar-morphology.mjs <Azgaar.json> <new-world.json> --auto | --region=0,0 [--region=1,0] [--settlement=42]');
  }
  const config = await readYaml('../editor.config.yaml');
  applyWorldScaleConfig(config, await readYaml('../config/world-scale.yaml'));
  applyWaterDomainConfig(config, await readYaml('../config/water-domain.yaml'));
  config.import.azgaarGuidance = await readYaml('../config/azgaar-guidance.yaml');
  const profileCatalog = resolveMountainProfiles(await readYaml('../config/mountain-profiles.yaml'));
  const document = importAzgaarFullJson(JSON.parse(await readFile(input, 'utf8')), config);
  const source = document.world.baseTerrain;
  const regionSize = profileCatalog.regionDefaults.regionSizeMeters;
  const metersPerCell = source.physical.widthMeters / source.bounds.widthCells;
  if (args.includes('--auto') && args.length !== 1) {
    throw new Error('--auto cannot be combined with explicit region selection.');
  }
  const regionIndices = args[0] === '--auto'
    ? selectMountainRegions(source, decodeGuidanceField(source, 'elevation'), profileCatalog.regionDefaults)
    : args.map((arg) => {
    if (arg.startsWith('--region=')) {
      const value = arg.slice('--region='.length);
      if (!/^-?\d+,-?\d+$/.test(value)) throw new Error(`Invalid region: ${arg}.`);
      return value.split(',').map(Number);
    }
    if (arg.startsWith('--settlement=')) {
      const id = arg.slice('--settlement='.length);
      const burg = source.settlements?.find((settlement) => String(settlement.id) === id);
      if (!burg) throw new Error(`Unknown settlement: ${id}.`);
      return [Math.floor(burg.cellX * metersPerCell / regionSize),
        Math.floor(burg.cellZ * metersPerCell / regionSize)];
    }
    throw new Error(`Unknown option: ${arg}.`);
  });
  if (!regionIndices.length) throw new Error('No qualifying mountain regions were found.');
  const prepared = await prepareAzgaarMorphology(document, {
    profileCatalog, worldScale: config.worldScale, regionIndices,
    onRegion: ({ x, z, completed, total }) => console.info(`Baked region ${x},${z} (${completed}/${total})`),
  });
  // Never replace an existing save.
  await writeFile(output, JSON.stringify(prepared), { flag: 'wx' });
  console.info(`Prepared world written to ${output}.`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
