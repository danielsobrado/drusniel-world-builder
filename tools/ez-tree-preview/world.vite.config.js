import { defineConfig } from 'vite';
import { readFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import yaml from 'js-yaml';
import base from '../../vite.config.js';
import { loadConfig } from '../../scripts/lib/ez-tree/config.mjs';
import { validateCandidateDirectory, sha256 } from '../../scripts/lib/ez-tree/validate.mjs';
import { bundleShrubLods } from '../../scripts/lib/ez-tree/shrub-bundle.mjs';
import { applyWorldOverlay } from '../../scripts/lib/ez-tree/world-overlay.mjs';

export default defineConfig(async env => {
  if (env.command !== 'serve') throw new Error('EZ-Tree preview is development-only.');
  const candidate = env.mode !== 'ez-tree-control';
  const detail = process.env.EZ_TREE_DETAIL ?? 'lod0';
  const directory = process.env.EZ_TREE_CANDIDATES;
  if (candidate && !directory) throw new Error('Set EZ_TREE_CANDIDATES to the validated candidate directory.');
  const configFile = resolve('editor.config.yaml');
  const mappingFile = resolve('config/ez-tree-world-preview.yaml');
  const source = yaml.load(await readFile(configFile, 'utf8'));
  const mapping = yaml.load(await readFile(mappingFile, 'utf8'));
  const manifest = candidate ? (await validateCandidateDirectory(directory, await loadConfig())).manifest : null;
  const overlay = applyWorldOverlay(source, mapping, manifest, { candidate, detail });
  const buffers = new Map();
  async function verifiedOutput(output) {
    const bytes = await readFile(join(directory, output.file));
    if (sha256(bytes) !== output.sha256) throw new Error('Candidate changed after validation.');
    return bytes;
  }
  for (const [url, output] of overlay.routes) {
    const bytes = output.bundle
      ? await bundleShrubLods(await Promise.all(output.bundle.map(verifiedOutput)))
      : await verifiedOutput(output);
    buffers.set(url, bytes);
  }
  const evidence = {
    mode: candidate ? 'candidate' : 'control', detail, impostors: false,
    configSha256: sha256(JSON.stringify(overlay.config)), mappingSha256: sha256(JSON.stringify(mapping)),
    manifestSha256: candidate ? sha256(await readFile(join(directory, 'manifest.json'))) : null,
    routes: Object.fromEntries([...buffers].map(([url, bytes]) => [url, sha256(bytes)])),
  };
  const config = typeof base === 'function' ? await base(env) : base;
  return {
    ...config,
    server: { ...config.server, host: '127.0.0.1', strictPort: true, port: candidate ? 5183 : 5184 },
    plugins: [{
      name: 'ez-tree-local-world-preview',
      enforce: 'pre',
      load(id) {
        if (id.endsWith('?compiled') && resolve(id.slice(0, -'?compiled'.length)) === configFile) {
          return 'export default ' + JSON.stringify(overlay.config) + ';';
        }
        return null;
      },
      configureServer(server) {
        server.middlewares.use((req, res, next) => {
          const pathname = req.url?.split('?')[0];
          if (pathname === '/__ezTreeCandidate') {
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify(evidence));
          } else if (buffers.has(pathname)) {
            res.setHeader('Content-Type', 'model/gltf-binary');
            res.end(buffers.get(pathname));
          } else next();
        });
      },
    }, ...config.plugins],
  };
});
