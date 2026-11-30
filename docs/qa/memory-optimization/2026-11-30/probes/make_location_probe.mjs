// Derives location_memory_probe.mjs from the project's location harness. The harness file is not changed.
// Adds: --high/--low (adaptive thresholds, changed only in the served page) and --gc 1 (forced GC, heap and ArrayBuffers per snapshot).
import { readFileSync, writeFileSync } from 'node:fs';
const repo = 'F:/Development/drusniel-world-builder';
let t = readFileSync(`${repo}/scripts/run-location-transition-qa.mjs`, 'utf8').replaceAll('\r\n', '\n');
const swap = (from, to) => { if (t.split(from).length !== 2) throw new Error('no single match: ' + from); t = t.replace(from, () => to); };
swap("import { chromium } from 'playwright';", `import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
const playwright = await import(pathToFileURL(createRequire('${repo}/package.json').resolve('playwright')).href);
const { chromium } = playwright.default ?? playwright;`);
t = t.replaceAll("from './lib/", `from 'file:///${repo}/scripts/lib/`);
swap("const outPath =", "const high = number('high', 0), low = number('low', 0), forceGc = number('gc', 0) === 1;\nconst outPath =");
swap("  site, cycles, dwellSeconds,", "  thresholds: high ? { high, low, patched: 0 } : 'default', forceGc,\n  site, cycles, dwellSeconds,");
swap("  page.setDefaultTimeout(300_000);\n", `  page.setDefaultTimeout(300_000);
  report.source = (await (await fetch(new URL('/__worldVisualSource', url))).json()).sourceSha;
  if (high) await page.route(/render-enhancements\\.yaml/, async route => {
    const response = await route.fetch();
    const body = (await response.text())
      .replace(/(surfaceAdaptiveHighMiB"?\\s*:\\s*)4096/, (_, key) => { report.thresholds.patched++; return key + high; })
      .replace(/(surfaceAdaptiveLowMiB"?\\s*:\\s*)3584/, (_, key) => { report.thresholds.patched++; return key + low; });
    await route.fulfill({ response, body });
  });
  const cdp = forceGc ? await page.context().newCDPSession(page) : null;
  const memory = async () => {
    if (!cdp) return null;
    for (let i = 0; i < 3; i++) await cdp.send('HeapProfiler.collectGarbage');
    const heap = await cdp.send('Runtime.getHeapUsage');
    return { heapMiB: +(heap.usedSize / 2 ** 20).toFixed(1), backingMiB: +(heap.backingStorageSize / 2 ** 20).toFixed(1) };
  };
`);
swap("  const snapshot = () => page.evaluate(async () => {", "  const snapshot = async () => ({ forced: await memory(), ...await page.evaluate(async () => {");
swap("      memory: Object.fromEntries(Object.entries(memory).filter(([, value]) => typeof value === 'number')) };\n  });",
  `      memory: Object.fromEntries(Object.entries(memory).filter(([, value]) => typeof value === 'number')),
      settings: (s => s && { adaptive: s.surfaceAdaptiveReclamationEnabled, reclaim: s.surfaceReclamationEnabled, high: s.surfaceAdaptiveHighMiB, low: s.surfaceAdaptiveLowMiB })(window.__editor.terrainView.stylizedConfig?.enhancements?.locationStructureBudget) };
  }) });`);
// backend.adapter does not exist in r187; the device carries the adapter's identity.
swap('const info = backend?.adapter?.info;', 'const info = backend?.adapter?.info ?? backend?.device?.adapterInfo;');
// A run whose settings did not take effect must not count as an exercise.
swap("  await setPhase('surface-boot');", `  report.settings = await page.evaluate(() => { const s = window.__editor.terrainView.stylizedConfig.enhancements.locationStructureBudget;
    return Object.fromEntries(Object.entries(s).filter(([key]) => /^surface.*(Reclamation|Warmup)Enabled$|^surfaceAdaptive(High|Low|Max)MiB$|^surfaceReclamationEnabled$/.test(key))); });
  if (high && (report.settings.surfaceAdaptiveHighMiB !== high || report.settings.surfaceAdaptiveLowMiB !== low)) throw new Error('Thresholds did not take effect: ' + JSON.stringify(report.settings));
  for (const key of new URLSearchParams(arg('flags', '')).keys()) {
    const setting = key.replace(/^locationS/, 's') + 'Enabled';
    if (report.settings[setting] !== true) throw new Error('Flag did not take effect: ' + key);
  }
  await setPhase('surface-boot');`);
// --sparse 1 keeps only the first-return frames, so the recorder itself does not grow the heap.
swap("if (state.last !== null) state.frames.push(", "if (state.last !== null && (!window.__sparse || phase === 'first-return')) state.frames.push(");
swap("  // One rAF recorder for the whole run", "  await page.evaluate(value => { window.__sparse = value; }, number('sparse', 0) === 1);\n  // One rAF recorder for the whole run");
writeFileSync('location_memory_probe.mjs', t);
console.log('written');
