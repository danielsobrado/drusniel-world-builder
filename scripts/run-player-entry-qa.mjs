// Player-entry acceptance: time to playable, then the first 15 s of play.
//
// Needs the dev server (`npm run dev`, for `window.__editor`) and the PC to itself:
// it opens a headed browser. Queue it (docs/queue/long-run-queue-*.md), never run it while
// the user is at the PC.
//
//   node scripts/run-player-entry-qa.mjs --url http://localhost:5173 [--runs 3] [--teleport 3000]
//     [--x <canonical> --z <canonical>] [--out tmp/player-entry-qa.json] [--headless]
//
// Per run: a cold editor→player entry at the editor focus (or --x/--z), a 4 s 360° turn
// started the frame the player is released, 11 s running forward, then a world-map style
// teleport --teleport metres east into unprepared ground with the same 15 s. Reports the
// entry state timeline, blockers left at release, frame p95/max/hitches over 50 ms for
// the play window only, pipelines built synchronously after release (shaderProfile), GPU
// memory before and after, a screenshot at release and any page errors.
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';

const arg = (name, fallback = null) => {
  const index = process.argv.indexOf(`--${name}`);
  return index === -1 ? fallback : (process.argv[index + 1] ?? fallback);
};
const url = new URL(arg('url', 'http://localhost:5173'));
url.searchParams.set('shaderProfile', '1');
const runs = Number(arg('runs', '1'));
const teleport = Number(arg('teleport', '3000'));
const out = path.resolve(arg('out', 'tmp/player-entry-qa.json'));
const spawn = arg('x') !== null ? { x: Number(arg('x')), z: Number(arg('z')) } : null;
fs.mkdirSync(path.dirname(out), { recursive: true });

const percentile = (values, p) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))] : null;
};

async function enter(page, label, start, args) {
  const started = Date.now();
  await page.evaluate(start, args);
  // Poll in the page so the timeline is in page time, not round-trip time.
  const entry = await page.evaluate(() => new Promise((resolve) => {
    const e = window.__editor, t0 = performance.now(), timeline = [];
    let last = null;
    const poll = () => {
      const state = e.playerEntry.getState();
      if (state.state !== last) { last = state.state; timeline.push({ state: last, ms: Math.round(performance.now() - t0) }); }
      if (state.state === 'FAILED') return resolve({ failed: true, timeline, state, error: document.querySelector('[data-role="error"]')?.textContent });
      if (!e.playerController.entryBlocked && ['PLAYING', 'IDLE'].includes(state.state)) {
        return resolve({ failed: false, timeline, state, readyMs: Math.round(performance.now() - t0),
          sync: window.__shaderProfiler?.getReport().pipelinesByKind['render-sync'] ?? null,
          memory: { ...e.terrainView.renderer.info.memory } });
      }
      if (performance.now() - t0 > 180000) return resolve({ failed: true, timeline, state, error: 'probe timeout' });
      requestAnimationFrame(poll);
    };
    poll();
  }));
  const shot = out.replace(/\.json$/, `-${label}.png`);
  await page.screenshot({ path: shot });
  if (entry.failed) return { label, ...entry, wallMs: Date.now() - started, shot };
  // The play window starts the frame the player is released: turn, then run.
  const play = await page.evaluate(() => new Promise((resolve) => {
    const e = window.__editor, p = e.playerController, frames = [], t0 = performance.now(), yaw0 = p.yaw;
    p.setHarnessActive(true);
    let previous = t0;
    const frame = (now) => {
      frames.push(now - previous); previous = now;
      const t = now - t0;
      if (t < 4000) p.setPose({ yaw: yaw0 + (t / 4000) * 2 * Math.PI });
      else p.setHarnessKeys(['KeyW', 'ShiftLeft']);
      if (t < 15000) return requestAnimationFrame(frame);
      p.setHarnessKeys([]);
      p.setHarnessActive(false);
      resolve({ frames, sync: window.__shaderProfiler?.getReport().pipelinesByKind['render-sync'] ?? null,
        memory: { ...e.terrainView.renderer.info.memory }, entry: e.playerEntry.getState() });
    };
    requestAnimationFrame(frame);
  }));
  const frames = play.frames.slice(1);
  return {
    label, ...entry, wallMs: Date.now() - started, shot,
    play: { frames: frames.length, p95: percentile(frames, 0.95), max: Math.max(...frames),
      over50: frames.filter((ms) => ms > 50).length, syncPipelinesAfterRelease: play.sync === null || entry.sync === null ? null : play.sync - entry.sync,
      memoryAfter: play.memory, entryAfter: play.entry },
  };
}

const browser = await chromium.launch({ headless: process.argv.includes('--headless'),
  args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--enable-gpu-rasterization'] });
const report = { url: url.href, at: new Date().toISOString(), runs: [] };
try {
  for (let run = 1; run <= runs; run += 1) {
    const context = await browser.newContext({ viewport: { width: 1600, height: 900 } });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
    const t0 = Date.now();
    await page.goto(url.href, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.__editor?.playerEntry && document.querySelector('.loading-overlay')?.hidden, null, { timeout: 300000 });
    const bootMs = Date.now() - t0;
    const cold = await enter(page, `run${run}-enter`, ([target]) => {
      const e = window.__editor;
      const focus = target ? e.terrainView.floatingOrigin.toRender(target.x, target.z) : e.viewModeController.getFocusWorld();
      e.viewModeController.setMode('player', { spawn: { x: focus.x, z: focus.z } });
    }, [spawn]);
    const moved = teleport > 0 && !cold.failed ? await enter(page, `run${run}-teleport`, ([metres]) => {
      const e = window.__editor, p = e.playerController.getStatus().position;
      const here = e.terrainView.floatingOrigin.toCanonical(p.x, p.z);
      void e.cameraCutCoordinator.cut({ x: here.x + metres, z: here.z, yaw: e.playerController.yaw, mode: 'player' });
    }, [teleport]) : null;
    report.runs.push({ run, bootMs, entries: [cold, moved].filter(Boolean), errors });
    await context.close();
    fs.writeFileSync(out, JSON.stringify(report, null, 2));
  }
} finally {
  await browser.close();
}
for (const run of report.runs) {
  for (const entry of run.entries) {
    console.log(`run ${run.run} ${entry.label}: ${entry.failed ? `FAILED ${entry.error}` : `ready ${entry.readyMs} ms`}`
      + (entry.play ? `, play p95 ${entry.play.p95?.toFixed(1)} ms, max ${entry.play.max.toFixed(1)} ms, >50 ms ${entry.play.over50}, sync pipelines ${entry.play.syncPipelinesAfterRelease}` : ''));
  }
  if (run.errors.length) console.log(`run ${run.run}: ${run.errors.length} page errors`);
}
console.log(`report: ${out}`);
