import fs from 'node:fs';
import yaml from 'js-yaml';
import { defineConfig } from 'vite';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { contentLibraryPlugin } from './scripts/content-library-plugin.mjs';
import { LAB_ENTRIES } from './scripts/lib/lab-entries.mjs';
import { compiledYamlPlugin } from './scripts/compiled-yaml-plugin.mjs';
import { missingAssetPlugin } from './scripts/missing-asset-plugin.mjs';

const root = path.dirname(fileURLToPath(import.meta.url));

const readYaml = (file) => yaml.load(fs.readFileSync(path.resolve(root, file), 'utf8'));

/** The scenarios of a World Simulator that runs as a service, as the game reaches them; nothing else of its API. */
function simulatorProxy() {
  const { simulator: { backend, path: prefix } } = readYaml('config/sleep.yaml');
  if (backend !== 'http') return {};
  const { server } = readYaml('world-simulator/config/simulator.yaml');
  return { [`${prefix}/scenarios`]: { target: `http://${server.host}:${process.env.WS_BACKEND_PORT ?? server.port}`, rewrite: (url) => url.replace(prefix, '/api') } };
}

export default defineConfig(({ mode }) => ({
  plugins: [compiledYamlPlugin(), contentLibraryPlugin(root), missingAssetPlugin(root)],
  resolve: {
    // The labs take three.js from here; a second copy would break their materials.
    dedupe: ['three'],
    alias: [
      { find: /^three$/, replacement: 'three/webgpu' },
    ],
  },
  // Reached from a worker, where Vite's scan does not look; found late, it would reload the page.
  optimizeDeps: { include: [...LAB_ENTRIES] },
  // The lab worker loads each lab with the first job that needs it.
  worker: { format: 'es' },
  server: {
    proxy: simulatorProxy(),
    // Evidence and scratch hold so many files that watching them kept the server from answering for minutes.
    watch: { ignored: ['tmp', 'docs', 'screenshots', 'test', 'tests', 'artifacts'].map((folder) => `${root.replaceAll('\\', '/')}/${folder}/**`) },
  },
  preview: { proxy: simulatorProxy() },
  build: {
    rollupOptions: {
      input: {
        app: path.resolve(root, 'index.html'),
        ...(mode === 'qa' && {
          workshopQa: path.resolve(root, 'workshop-qa.html'),
          stoneholdQa: path.resolve(root, 'stonehold-qa.html'),
        }),
      },
    },
  },
}));
