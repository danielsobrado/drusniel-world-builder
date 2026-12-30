import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
// WebGPU needs a secure context, which localhost is. Nothing listens there: every request is answered below.
const ORIGIN = 'http://localhost:1';
const PAGE = `<!doctype html><link rel="icon" href="data:,"><script type="importmap">${JSON.stringify({ imports: {
  three: '/node_modules/three/build/three.webgpu.js',
  'three/webgpu': '/node_modules/three/build/three.webgpu.js',
  'three/tsl': '/node_modules/three/build/three.tsl.js',
  surface: `/${path.relative(root, fileURLToPath(import.meta.resolve('procedural-texture-lab/surface'))).split(path.sep).join('/')}`,
} })}</script>`;
/** Software WebGPU, so an asset does not depend on the machine that baked it. */
const BROWSER_ARGS = ['--enable-unsafe-webgpu', '--use-webgpu-adapter=swiftshader', '--ignore-gpu-blocklist'];
const MAPS = ['color', 'normal', 'arm'];

async function openLab() {
  const [{ WebGPURenderer }, { SurfaceBaker, surfacePreset }] = await Promise.all([import('three/webgpu'), import('surface')]);
  const renderer = new WebGPURenderer();
  await renderer.init();
  // three.js falls back to WebGL by itself, whose targets are read back the other way up.
  if (!renderer.backend.isWebGPUBackend) throw new Error('This browser has no software WebGPU: set CHROME_BIN to a full Chromium.');
  const baker = new SurfaceBaker(renderer);
  const encode = (bytes) => {
    let text = '';
    for (let at = 0; at < bytes.length; at += 32768) text += String.fromCharCode(...bytes.subarray(at, at + 32768));
    return btoa(text);
  };
  window.bakeSurface = async ({ surface: id, seed, tileMetres, shape, weather }, size, maps) => {
    const preset = surfacePreset(id);
    const surface = await baker.bake({
      ...preset, seed, tileMetres, shape: { ...preset.shape, ...shape }, weather: { ...preset.weather, ...weather },
    }, { size });
    const result = {};
    for (const [index, map] of maps.entries()) {
      result[map] = encode(await renderer.readRenderTargetPixelsAsync(surface[map].renderTarget, 0, 0, size, size, index));
    }
    surface.dispose();
    return result;
  };
}

/**
 * Bakes Procedural Texture Lab surfaces in a headless browser.
 * `work` is given `bake(recipe, size)`, which returns RGBA bytes by map: color (sRGB), normal and arm.
 */
export async function withSurfaceBaker(work) {
  // The full Chromium: Playwright's default headless shell may have no WebGPU adapter.
  const browser = await chromium.launch({ channel: 'chromium', executablePath: process.env.CHROME_BIN, args: BROWSER_ARGS });
  try {
    const page = await browser.newPage();
    await page.route('**/*', async (route) => {
      const { pathname } = new URL(route.request().url());
      if (pathname === '/') return route.fulfill({ contentType: 'text/html', body: PAGE });
      if (!pathname.startsWith('/node_modules/')) return route.abort();
      return route.fulfill({ contentType: 'text/javascript', body: await readFile(path.join(root, pathname)) });
    });
    await page.goto(ORIGIN);
    await page.evaluate(openLab);
    return await work(async (recipe, size) => {
      const maps = await page.evaluate(([value, edge, names]) => window.bakeSurface(value, edge, names), [recipe, size, MAPS]);
      return Object.fromEntries(Object.entries(maps).map(([name, text]) => [name, new Uint8Array(Buffer.from(text, 'base64'))]));
    });
  } finally {
    await browser.close();
  }
}
