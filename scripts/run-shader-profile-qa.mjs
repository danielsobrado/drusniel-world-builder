import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function readArg(name, fallback = null) {
  const index = process.argv.indexOf(`--${name}`);
  return index === -1 ? fallback : (process.argv[index + 1] ?? fallback);
}

function hasFlag(name) {
  return process.argv.includes(`--${name}`);
}

const baseUrl = readArg('url', 'http://127.0.0.1:4189').replace(/\/$/, '');
const extraQuery = readArg('query', '');
const outputPath = path.resolve(readArg('out', path.join(root, 'tmp', 'shader-profile-qa.json')));
const dumpWgslDir = readArg('dump-wgsl', null);
const timeoutMs = Number(readArg('timeoutMs', '180000'));

fs.mkdirSync(path.dirname(outputPath), { recursive: true });

const browser = await chromium.launch({
  headless: !hasFlag('headed'),
  args: [
    '--enable-unsafe-webgpu',
    '--ignore-gpu-blocklist',
    '--use-angle=default',
    '--enable-gpu-rasterization',
  ],
});

try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const page = await context.newPage();
  page.setDefaultTimeout(timeoutMs);
  const errors = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`console: ${msg.text()}`);
  });
  page.on('pageerror', (err) => errors.push(`page: ${err.message}`));

  const cdp = await context.newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });

  const target = new URL(baseUrl);
  target.pathname = `${target.pathname.replace(/\/$/, '')}/`;
  target.searchParams.set('assetQa', '1');
  target.searchParams.set('profile', '1');
  target.searchParams.set('shaderProfile', '1');
  if (extraQuery) {
    for (const [k, v] of new URLSearchParams(extraQuery).entries()) {
      target.searchParams.set(k, v);
    }
  }

  await page.goto(target.href, { waitUntil: 'domcontentloaded', timeout: timeoutMs });
  await page.waitForFunction(
    () => window.__assetStartupTelemetry?.status === 'done',
    null,
    { timeout: timeoutMs },
  );

  // Keep sampling after the first frame: the full terrain material and the post-frame hitch window land later.
  await page.waitForFunction(() => {
    const r = window.__assetStartupTelemetry.getReport();
    return r.postFirstFrame.complete && r.navigationToFullTerrainMs !== null;
  }, null, { timeout: timeoutMs }).catch(() => errors.push('qa: full terrain or post-frame window did not complete'));

  const data = await page.evaluate((wantDump) => {
    const startup = window.__assetStartupTelemetry.getReport();
    const shaderProfile = window.__shaderProfiler?.getReport({ topN: 12 }) ?? null;
    const dumpedSources = wantDump && shaderProfile
      ? shaderProfile.largestShaders.slice(0, 4).map((mod) => ({
        index: mod.index,
        label: mod.label,
        sourceHash: mod.sourceHash,
        bytes: mod.bytes,
        source: window.__shaderProfiler.getSource(mod.sourceHash),
      }))
      : null;
    return { startup, shaderProfile, dumpedSources };
  }, Boolean(dumpWgslDir));

  if (dumpWgslDir && data.dumpedSources) {
    fs.mkdirSync(dumpWgslDir, { recursive: true });
    for (const item of data.dumpedSources) {
      if (!item.source) continue;
      const safeLabel = (item.label || 'shader').replace(/[^a-zA-Z0-9_-]+/g, '_');
      fs.writeFileSync(path.join(dumpWgslDir, `${item.index}_${safeLabel}_${item.sourceHash}.wgsl`), item.source);
    }
  }
  delete data.dumpedSources;

  fs.writeFileSync(outputPath, `${JSON.stringify({ url: target.href, errors, ...data }, null, 2)}\n`);

  if (errors.length > 0) {
    console.warn(`Browser console errors (${errors.length}): ${errors[0]}`);
  }

  const s = data.startup;
  const p = data.shaderProfile;
  console.log(`URL: ${target.href}`);
  console.log(`First frame: ${s.navigationToFirstFrameMs} ms | Assets ready: ${s.navigationToAssetsReadyMs} ms`);
  const pf = s.postFirstFrame;
  console.log(`Full terrain: ${s.navigationToFullTerrainMs} ms | after first frame (${pf.windowMs} ms): ${pf.frames} frames, p95 ${pf.p95FrameMs} ms, max ${pf.maxFrameMs} ms, hitches>${pf.hitchMs} ms: ${pf.hitches}`);
  if (s.diagnostics?.spans?.length) {
    const interesting = new Set(['terrain.rendererInit', 'terrain.streaming', 'terrain.uploads', 'warmup.character', 'warmup.postCompile', 'warmup.parallelPipelines', 'warmup.actualPass', 'warmup.waterCaptures']);
    for (const span of s.diagnostics.spans) {
      if (interesting.has(span.name)) console.log(`  stage ${span.name}: ${span.durationMs} ms`);
    }
  }
  if (p) {
    console.log(`Shaders: ${p.shaderModules} total (${p.uniqueShaderModules} unique, ${p.duplicateShaderModules} dup) | WGSL: ${(p.totalWgslBytes / 1024).toFixed(1)} KB`);
    console.log(`Pipelines: ${p.pipelines} total (${p.uniquePipelines} unique, ${p.duplicatePipelines} dup) | kinds=${JSON.stringify(p.pipelinesByKind)} | maxAsync=${p.maxAsyncCompleteMs} ms`);
    console.log('Top 6 largest shaders:');
    for (const mod of p.largestShaders.slice(0, 6)) {
      console.log(`  #${mod.index} ${(mod.bytes / 1024).toFixed(1)} KB | fns=${mod.fnCount} samples=${mod.textureSampleCount} vars=${mod.varCount} hash=${mod.sourceHash} label="${mod.label}"`);
    }
  }
  await context.close();
} finally {
  await browser.close();
}
