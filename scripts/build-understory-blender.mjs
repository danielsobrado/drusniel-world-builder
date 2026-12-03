import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { assets } from './understory-sources.config.mjs';

const [task, ...args] = process.argv.slice(2);
const scripts = {
  scans: 'tools/blender/understory_scans/build_understory_scans.py',
  bushes: 'tools/blender/biome_understory/build_aaa_bushes.py',
};

if (!Object.hasOwn(scripts, task)) {
  console.error('Expected Blender understory task: scans or bushes.');
  process.exitCode = 1;
} else {
  const configArgs = [];
  if (task === 'scans') {
    mkdirSync('tmp/understory', { recursive: true });
    writeFileSync('tmp/understory/sources.json', JSON.stringify(assets));
    configArgs.push('--config', 'tmp/understory/sources.json');
  }
  const result = spawnSync(process.env.BLENDER_EXECUTABLE || 'blender',
    ['-b', '--factory-startup', '--python', scripts[task], '--', ...configArgs, ...args],
    { stdio: 'inherit' });
  if (result.error) {
    console.error('Unable to start Blender. Set BLENDER_EXECUTABLE or add Blender to PATH.', result.error);
  }
  process.exitCode = result.status ?? 1;
}
