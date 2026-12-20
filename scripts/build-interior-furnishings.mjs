import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { furnishings, furnishingsAtlas } from './interior-props-sources.config.mjs';

// The room furnishings pack (RoomProps): every piece in interior-props-sources.config.mjs `furnishings`,
// extracted first by `npm run extract:authored-assets`, then baked by headless Blender.
mkdirSync('tmp/interior-furnishings', { recursive: true });
writeFileSync('tmp/interior-furnishings/sources.json', JSON.stringify({ atlas: furnishingsAtlas, props: furnishings }));
const result = spawnSync(process.env.BLENDER_EXECUTABLE || 'blender',
  ['-b', '--factory-startup', '--python', 'tools/blender/interior_props/build_interior_furnishings.py', '--', '--config', 'tmp/interior-furnishings/sources.json'],
  { stdio: 'inherit' });
if (result.error) console.error('Unable to start Blender. Set BLENDER_EXECUTABLE or add Blender to PATH.', result.error);
if (result.status === 0) copyFileSync('tmp/interior-furnishings/report.json', 'public/assets/settlement-props/interior-furnishings.json');
process.exitCode = result.status ?? 1;
