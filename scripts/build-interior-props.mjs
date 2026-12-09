import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { props } from './interior-props-sources.config.mjs';

// The room prop pack (RoomProps): every scan in interior-props-sources.config.mjs, built by headless Blender.
mkdirSync('tmp/interior-props', { recursive: true });
writeFileSync('tmp/interior-props/sources.json', JSON.stringify(props));
const result = spawnSync(process.env.BLENDER_EXECUTABLE || 'blender',
  ['-b', '--factory-startup', '--python', 'tools/blender/interior_props/build_interior_props.py', '--', '--config', 'tmp/interior-props/sources.json'],
  { stdio: 'inherit' });
if (result.error) console.error('Unable to start Blender. Set BLENDER_EXECUTABLE or add Blender to PATH.', result.error);
if (result.status === 0) copyFileSync('tmp/interior-props/report.json', 'public/assets/settlement-props/interior-props.json');
process.exitCode = result.status ?? 1;
