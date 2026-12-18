import fs from 'node:fs';
import path from 'node:path';

const ASSET_FILE = /^\/assets\/.+\.(glb|gltf|bin|ktx2|png|jpe?g|webp|json)$/i;

/**
 * The dev server answers a missing model or texture with its SPA fallback (index.html, status
 * 200), which loaders report as a corrupt file. Answer 404 instead, so the app can tell a file
 * absent from this checkout from a broken one (StylizedVariantResidency `absentIsOptional`).
 */
export function missingAssetPlugin(root) {
  const publicRoot = path.resolve(root, 'public');
  return {
    name: 'missing-asset-404',
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        const url = decodeURIComponent((request.url ?? '').split('?')[0]);
        if (!ASSET_FILE.test(url)) return next();
        const file = path.resolve(publicRoot, `.${url}`);
        if (!file.startsWith(`${publicRoot}${path.sep}`) || fs.existsSync(file)) return next();
        response.statusCode = 404;
        response.end(`${url} is not in this checkout.`);
      });
    },
  };
}
