import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import yaml from 'js-yaml';
import { treeImpostorBakeConfiguration } from '../../src/editor/stylized/impostor/TreeImpostorManifest.js';

const SOURCES = [
  'src/config/VisualFinish.js',
  'src/config/CrownFinish.generated.js',
  'src/editor/stylized/StylizedTreeMaterials.js',
  'src/editor/stylized/StylizedTreeView.js',
  'src/editor/stylized/StylizedTreePrototypes.js',
  'src/editor/stylized/StylizedPrototypeBake.js',
  'src/editor/stylized/AuthoredTextureNode.js',
  'src/editor/stylized/RepeatMipTextureLoad.js',
  'src/editor/stylized/AuthoredFoliageMaterial.js',
  'src/editor/stylized/forest/canopyGrade.js',
  'src/editor/stylized/forest/authoredCrownShade.js',
  'src/editor/stylized/forest/foliageCalibration.js',
  'src/editor/stylized/forest/foliageCalibrationParameters.js',
  'src/editor/stylized/forest/barkGrade.js',
  'src/editor/stylized/forest/TreeBarkMaterial.js',
  'src/editor/stylized/forest/TreeSurfaceMaterial.js',
  'src/editor/stylized/forest/FoliageNodeMaterial.js',
  'src/editor/stylized/forest/TreeFoliageSurface.js',
  'src/editor/stylized/forest/crownProfile.js',
  'src/editor/stylized/forest/CanopyVisibility.js',
  'src/editor/stylized/forest/CanopySky.js',
  'src/editor/stylized/forest/treeSurfaceSettings.js',
  'src/editor/stylized/forest/speciesOpticalProfiles.js',
  'src/editor/stylized/forest/CanopyVisibilityLabCache.js',
  'src/editor/performance/qa/ExactVisualCache.js',
  'src/editor/stylized/forest/FoliageVisualUniforms.js',
  'src/editor/stylized/forest/FoliageVisualParameters.js',
  'src/editor/stylized/forest/TreeWetSurface.js',
  'src/editor/stylized/forest/BarkParallax.js',
  'src/editor/stylized/forest/crownEdge.js',
  'src/editor/stylized/forest/ForestSpeciesGeometry.js',
  'src/editor/stylized/forest/ProceduralBarkTextures.js',
  'src/editor/stylized/forest/ScannedBarkLibrary.js',
  'src/editor/stylized/forest/straightAlphaTexture.js',
  'src/editor/stylized/barkWeathering.js',
  'src/editor/stylized/impostor/TreeImpostorBaker.js',
  'src/editor/stylized/impostor/TreeImpostorAtlasPixels.js',
  'src/editor/stylized/impostor/TreeImpostorSupersample.js',
  'src/editor/stylized/impostor/TreeImpostorNormalEncoding.js',
  'src/editor/stylized/impostor/impostorFrame.js',
];
const hash = value => createHash('sha256').update(value).digest('hex');

/** Offline provenance guards source edits even when geometry counts stay equal. */
async function inspectInputs(root, sourceFiles) {
  const config = yaml.load(await readFile(path.join(root, 'editor.config.yaml'), 'utf8')).stylizedSurface;
  const assets = config.assets;
  const assetPaths = [assets.scene, assets.barkColor, assets.barkAo, assets.barkHeight,
    ...(config.trees.cardsPerLobe > 0 ? [assets.foliageCard] : []),
    ...Object.values(assets.barkScans ?? {}).flatMap(stem => [`${stem}-albedo-height.png`, `${stem}-normal-roughness.png`]),
    ...(assets.treeVariants ?? []).map(value => value.scene)].filter(Boolean);
  const files = [...new Set([...sourceFiles, ...assetPaths.map(value => `public/${value.replace(/^\//, '')}`)])].sort();
  const sources = new Set(sourceFiles);
  return {
    version: 1,
    configuration: hash(JSON.stringify(treeImpostorBakeConfiguration(config))),
    files: Object.fromEntries(await Promise.all(files.map(async file => {
      let bytes;
      try {
        bytes = await readFile(path.join(root, file));
      } catch (error) {
        if (error.code === 'ENOENT') return [file, null];
        throw error;
      }
      return [file, hash(sources.has(file) ? bytes.toString('utf8').replaceAll('\r\n', '\n') : bytes)];
    }))),
  };
}

function missingInputs(files) {
  const missing = Object.keys(files).filter(file => files[file] === null);
  return missing.length ? [`Missing tree impostor inputs (${missing.length})`, ...missing] : [];
}

export async function treeImpostorSourceInputs(root = process.cwd(), sourceFiles = SOURCES) {
  const inputs = await inspectInputs(root, sourceFiles);
  const missing = missingInputs(inputs.files);
  if (missing.length) throw new Error(missing.join('\n'));
  return inputs;
}

export async function validateTreeImpostorSourceInputs(manifest, root = process.cwd(), sourceFiles = SOURCES) {
  const expected = manifest.sourceInputs;
  if (!expected || expected.version !== 1) throw new Error('Tree impostors have no source provenance. Run npm run bake:impostors.');
  const current = await inspectInputs(root, sourceFiles);
  const issues = missingInputs(current.files);
  if (current.configuration !== expected.configuration) issues.push('Tree impostor bake configuration changed.');
  for (const [file, digest] of Object.entries(current.files)) {
    if (digest && expected.files?.[file] !== digest) issues.push(`Tree impostor source changed: ${file}`);
  }
  for (const file of Object.keys(expected.files ?? {})) {
    if (!Object.hasOwn(current.files, file)) issues.push(`Retired tree impostor source: ${file}`);
  }
  if (issues.length) throw new Error([...issues, 'Restore missing inputs before running npm run bake:impostors.'].join('\n'));
}
