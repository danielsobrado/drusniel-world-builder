#!/usr/bin/env node
// P0 control inventory for the visual realism programme
// (docs/plans/visual-realism/01-contracts-2026-12-20.md). Writes
// tmp/visual-realism/<SHA>/inventory/: control digests, the four owner searches and the
// integration-map owner table. Runtime-only columns (passes, variant keys, bindings) are
// left as `pending-runtime-capture` for the native/software campaign.
import { createHash } from 'node:crypto';
import { execFileSync, execSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import yaml from 'js-yaml';
import { validateVisualRealismConfig } from '../src/render/realism/validateVisualRealismConfig.js';
import { describeVisualCapabilities, resolveVisualProfile } from '../src/render/realism/resolveVisualProfile.js';
import { parseVisualOverrides } from '../src/render/realism/parseVisualOverrides.js';

const root = process.cwd();
const run = (cmd, args) => execFileSync(cmd, args, { cwd: root, encoding: 'utf8' });
const sha256 = path => createHash('sha256').update(readFileSync(join(root, path))).digest('hex');
const grep = (pattern) => {
  try {
    return execFileSync('git', ['grep', '-nE', pattern, '--', 'src'], { cwd: root, encoding: 'utf8', maxBuffer: 64 << 20 });
  } catch (error) {
    if (error.status === 1) return '';
    throw error;
  }
};

const SEARCHES = [
  ['surface-ambient-wetness', 'worldSurfaceAmbient|townSurfaceAmbient|wetTownSurface|wetnessTexel|applyWorldSurfaceContact'],
  ['relief-room-lit', 'parallaxDirection|untiledPavingSamples|filterSpecularRoughness|roomSurface|litMaterial'],
  ['viewport-probes-ssgi', 'viewport[A-Za-z]*Texture|LightProbeGrid|ssgi\\(|renderPipelinesSyncGameplay'],
  ['spell-residency-preparation', 'spellWorldLight|markGround|CloseResidency|StreamedDrawPreparation|WSC_RESOLUTION'],
];

// Integration map of 01-contracts: existing owners per proposed helper.
const OWNERS = [
  ['resolveVisualProfile', ['src/config/loadEditorConfig.js', 'config/render-enhancements.yaml']],
  ['bakeSurfaceRecipe', ['src/editor/world/settlements/surfaces/SettlementProceduralBaker.js', 'scripts/export-ptl-settlement-recipes.mjs']],
  ['sampleRealismSurface', ['src/editor/world/settlements/paving/pavingUntiling.js', 'src/editor/towns/TownKitMaterial.js', 'src/editor/materials/TerrainTransitionNodes.js']],
  ['resolveSurfaceConditions', ['src/editor/stylized/groundContact/GroundContactField.js', 'src/editor/stylized/groundContact/wscTexelWriter.js', 'src/editor/stylized/worldSurfaceContext/WorldSurfaceContextState.js']],
  ['(consume P3)', ['src/editor/weather/wetness/wetnessFieldModel.js', 'src/editor/weather/wetness/WetnessGroundAnalysis.js', 'src/render/materials/townWetness.js', 'src/editor/world/settlements/view/SettlementSnow.js']],
  ['evaluateAmbientTransfer', ['src/editor/stylized/worldSurfaceContext/WorldSurfaceAmbient.js', 'src/editor/stylized/worldSurfaceContext/TownSurfaceAmbient.js', 'src/editor/stylized/forest/foliageLight.js']],
  ['buildAtmosphereTables', ['src/editor/stylized/sky/sunHaze.js', 'src/editor/world/MacroFarTerrainView.js']],
  ['traceRelief', ['src/editor/towns/TownKitMaterial.js', 'src/editor/world/settlements/paving/pavingUntiling.js']],
  ['sampleRoomEnvironment / evaluateSurfaceOptics', ['src/editor/world/settlements/view/interior/RoomPlan.js', 'src/editor/world/settlements/view/interior/RoomOcclusion.js', 'src/editor/world/settlements/view/interior/InteriorMeshes.js', 'src/editor/world/settlements/view/interior/RoomSurface.js']],
  ['resolvePlantResponse', ['src/editor/stylized/forest/closeResidency.js']],
  ['emitVisualEvent', ['src/editor/vfx/']],
  ['(preparation and comparisons)', ['src/render/preparation/StreamedDrawPreparation.js', 'src/editor/performance/qa/R187RenderExperiments.js']],
];
const RUNTIME_COLUMNS = ['stage', 'coordinateSpace', 'lightOwner', 'colourOwner', 'passes', 'variantKey', 'bindings', 'loadOwner', 'disposeOwner'];

const sha = run('git', ['rev-parse', 'HEAD']).trim();
const out = join(root, 'tmp', 'visual-realism', sha, 'inventory');
mkdirSync(join(out, 'searches'), { recursive: true });

const configFiles = ['editor.config.yaml', ...readdirSync(join(root, 'config')).filter(f => f.endsWith('.yaml')).sort().map(f => `config/${f}`)];
const source = validateVisualRealismConfig(yaml.load(readFileSync(join(root, 'config/visual-realism.yaml'), 'utf8')));
const profiles = Object.fromEntries([
  ['webgpu-high', describeVisualCapabilities({ backend: 'webgpu' }, { quality: 'high' }), ''],
  ['webgpu-medium', describeVisualCapabilities({ backend: 'webgpu' }, { quality: 'medium' }), ''],
  ['webgl', describeVisualCapabilities({ backend: 'webgl' }, { quality: 'low' }), ''],
  ['off', describeVisualCapabilities({ backend: 'webgpu' }, { quality: 'high' }), '?realism=0'],
].map(([name, caps, search]) => [name, resolveVisualProfile(source, caps, parseVisualOverrides(search))]));
const threePackage = JSON.parse(readFileSync(join(root, 'node_modules/three/package.json'), 'utf8'));

const control = {
  baseSHA: sha,
  capturedAt: new Date().toISOString(),
  statusShort: run('git', ['status', '--short']).split('\n').filter(Boolean),
  node: process.version,
  npm: execSync('npm --version', { cwd: root, encoding: 'utf8' }).trim(),
  three: threePackage.version,
  lockfileSha256: sha256('package-lock.json'),
  assetRegistrySha256: existsSync(join(root, 'assets/asset-registry.json')) ? sha256('assets/asset-registry.json') : null,
  configSha256: Object.fromEntries(configFiles.map(f => [f, sha256(f)])),
  visualProfiles: Object.fromEntries(Object.entries(profiles).map(([k, p]) => [k, { tier: p.tier, digest: p.digest, reasons: p.reasons }])),
};
writeFileSync(join(out, 'control.json'), `${JSON.stringify(control, null, 2)}\n`);

const hitsByFile = new Map();
for (const [name, pattern] of SEARCHES) {
  const text = grep(pattern);
  writeFileSync(join(out, 'searches', `${name}.txt`), `$ git grep -nE '${pattern}' -- src\n${text}`);
  for (const line of text.split('\n').filter(Boolean)) {
    const file = line.slice(0, line.indexOf(':'));
    hitsByFile.set(file, (hitsByFile.get(file) ?? 0) + 1);
  }
}

const owners = OWNERS.map(([helper, paths]) => ({
  helper,
  owners: paths.map(path => ({
    path,
    exists: existsSync(join(root, path)),
    searchHits: [...hitsByFile].filter(([file]) => file === path || (path.endsWith('/') && file.startsWith(path)))
      .reduce((sum, [, n]) => sum + n, 0),
    ...Object.fromEntries(RUNTIME_COLUMNS.map(column => [column, 'pending-runtime-capture'])),
  })),
}));
writeFileSync(join(out, 'owners.json'), `${JSON.stringify(owners, null, 2)}\n`);

const missing = owners.flatMap(o => o.owners.filter(x => !x.exists).map(x => x.path));
console.log(`visual-realism inventory → ${out}`);
console.log(`profiles: ${Object.entries(profiles).map(([k, p]) => `${k}=${p.tier}/${p.digest}`).join(' ')}`);
console.log(missing.length ? `missing owners: ${missing.join(', ')}` : 'all integration-map owners present');
