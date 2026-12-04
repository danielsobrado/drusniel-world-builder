import { readFile, writeFile, mkdir, mkdtemp, rm } from 'node:fs/promises';
import { resolve, join, dirname } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';

function blobHash(bytes) {
  return createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');
}

export async function prepareSource(config, cacheOnly = false) {
  const cache = resolve('tmp/ez-tree-source', config.upstream);
  const parent = resolve('tmp/ez-tree-build');
  await mkdir(parent, { recursive: true });
  const directory = await mkdtemp(join(parent, 'source-'));
  try {
    for (const [file, hash] of Object.entries(config.sourceFiles)) {
      if (!/^(LICENSE|src\/app\/public\/textures\/LICENSE\.md|src\/lib\/[a-z0-9_./-]+\.(js|json))$/.test(file) ||
          file.split('/').includes('..') || !/^[a-f0-9]{40}$/.test(hash)) throw new Error('Invalid source lock.');
      const cached = join(cache, file);
      let bytes;
      try { bytes = await readFile(cached); } catch (error) {
        if (error.code !== 'ENOENT' || cacheOnly) throw error;
        const response = await fetch(`https://raw.githubusercontent.com/dgreenheck/ez-tree/${config.upstream}/${file}`, { signal: AbortSignal.timeout(30000) });
        if (!response.ok) throw new Error(`EZ-Tree source download failed: ${file} (${response.status})`);
        bytes = Buffer.from(await response.arrayBuffer());
        if (blobHash(bytes) !== hash) throw new Error(`Source integrity failed: ${file}`);
        await mkdir(dirname(cached), { recursive: true });
        await writeFile(cached, bytes);
      }
      if (blobHash(bytes) !== hash) throw new Error(`Source integrity failed: ${file}`);
      let content = bytes.toString('utf8');
      if (file.endsWith('.js')) {
        content = content.replace(/(from\s+['"])(\.\.?\/[^'"]+)(['"])/g, (_, a, b, c) => a + (b.endsWith('.js') ? b : b + '.js') + c);
        if (file.endsWith('/tree.js')) {
          if (!content.includes('new Uint16Array(buffers.indices)')) throw new Error('Upstream index patch no longer applies.');
          content = content.replace('new Uint16Array(buffers.indices)', 'new (buffers.verts.length / 3 > 65536 ? Uint32Array : Uint16Array)(buffers.indices)');
          const normal = 'new THREE.Vector3(0, 0, 1).applyEuler(orientation)';
          if (!content.includes(normal)) throw new Error('Upstream crossed-card normal patch no longer applies.');
          content = content.replace(normal, 'new THREE.Vector3(0, 0, 1).applyEuler(new THREE.Euler(0, rotation, 0)).applyEuler(orientation)');
        }
      }
      const target = join(directory, file);
      await mkdir(dirname(target), { recursive: true });
      await writeFile(target, content);
    }
    await writeFile(join(directory, 'src/lib/presets/index.js'), "export function loadPreset() { throw new Error('Use locked recipe presets'); }\n");
    const { Tree } = await import(pathToFileURL(join(directory, 'src/lib/tree.js')).href);
    const { default: TreeOptions } = await import(pathToFileURL(join(directory, 'src/lib/options.js')).href);
    return { Tree, TreeOptions, directory, dispose: () => rm(directory, { recursive: true, force: true }) };
  } catch (error) {
    await rm(directory, { recursive: true, force: true });
    throw error;
  }
}
