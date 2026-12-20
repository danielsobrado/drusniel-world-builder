import { mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright';
import sharp from 'sharp';
import { prepareVisualPose } from '../world-visual-prepare-pose.mjs';
import { qaBrowserLaunchOptions } from '../perf-environment.mjs';
import { waitForPerfRunLock } from '../../perf-run-lock.mjs';
import { adapterProblem } from '../vegetation-response/machines.mjs';
import { foliageMask, linearLuminance } from '../vegetation-response/motionClips.mjs';
import { collectApproach, contactSheet } from './review.mjs';
import { repeatNoise, seamScore } from './scoring.mjs';

/** Runs in both snapshots using only base renderer fields available before CF01. */
function findTarget({ tier, pinned }) {
  const e = window.__editor, s = e.stylizedSurface, camera = e.viewModeController.camera;
  const views = tier === 'tree' ? [s.treeView] : tier === 'shrub' ? [s.bushView] : [s.groundDetailView,s.tropicalKitView];
  const direction = camera.getWorldDirection(camera.position.clone());
  let best;
  for (const view of views) for (const parts of view?.renderers ?? view?.meshes ?? []) for (const mesh of parts ?? []) {
    if (!mesh?.visible || !mesh.count || !mesh.material.foliageVisibilityNode || !mesh.geometry.attributes.instanceDither) continue;
    if (!mesh.geometry.boundingSphere) mesh.geometry.computeBoundingSphere();
    const matrix = mesh.matrixWorld.clone();
    for (let i = 0; i < mesh.count; i++) {
      mesh.getMatrixAt(i, matrix);
      const sphere = mesh.geometry.boundingSphere.clone().applyMatrix4(matrix).applyMatrix4(mesh.matrixWorld);
      const delta = sphere.center.clone().sub(camera.position);
      if (delta.dot(direction) <= 0 || !sphere.radius) continue;
      const distance = delta.length();
      const seed = mesh.geometry.attributes.instanceDither.getY(i);
      const point = e.terrainView.floatingOrigin.toCanonical(sphere.center.x, sphere.center.z);
      if (pinned && (seed !== pinned.seed || mesh.name !== pinned.name ||
        Math.hypot(point.x - pinned.x, point.z - pinned.z, sphere.center.y - pinned.y, sphere.radius - pinned.radius) > 0.001)) continue;
      if (best && (distance > best.distance || (distance === best.distance && seed >= best.seed))) continue;
      best = { ...point, y: sphere.center.y, radius: sphere.radius, name: mesh.name, seed, distance };
    }
  }
  if (!best) throw new Error('No visible ' + tier + ' target');
  return best;
}

async function buffer(file) {
  const {data,info} = await sharp(file).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  return { data, info };
}

async function compare(dir, key, cfg) {
  const frames = [];
  let width;
  for (const side of ['A','B']) {
    const load = mode => buffer(path.join(dir,side,key+'-'+mode+'.png'));
    const [image,mask,albedo,shadow] = await Promise.all(['D00','D24','D01','D19'].map(load));
    width = image.info.width;
    const luma = img => linearLuminance(img.data, img.info.channels);
    frames.push({ luma: luma(image), mask: foliageMask(mask.data, mask.info.channels), albedo: luma(albedo), shadow: luma(shadow) });
  }
  return seamScore(frames[0], frames[1], width, cfg);
}

export async function capturePair({ cfg, options, sides, machine, report }) {
  const fixture = JSON.parse(await readFile('scripts/fixtures/environment-look-shots.json', 'utf8'));
  const poses = new Map(fixture.poses.map(p => [p.id, p]));
  const targets = new Map(), diagnostics = new Set();
  const release = await waitForPerfRunLock(path.resolve('tmp', 'perf-browser-' + process.platform + '.lock'));
  let browser;
  try {
    browser = await chromium.launch({ headless: false, ...qaBrowserLaunchOptions(), channel: machine.browserChannel,
      args: ['--enable-unsafe-webgpu','--ignore-gpu-blocklist','--force_high_performance_gpu','--disable-renderer-backgrounding'] });
    for (const [side, origin] of Object.entries(sides)) {
      const dir = path.join(options.out,side);
      await mkdir(dir);
      const page = await browser.newPage({ viewport: options.viewport, deviceScaleFactor: 1 });
      page.on('pageerror', err => report.errors.push(side + ': ' + err.message));
      const url = new URL(origin);
      url.searchParams.set('qaVisual','1');
      await page.goto(url.href, { waitUntil: 'domcontentloaded', timeout: 600000 });
      await page.waitForFunction(() => !!window.__worldVisualQa, null, { timeout: 600000 });
      const adapter = await page.evaluate(() => {
        const e = window.__editor, renderer = e.terrainView.renderer;
        const info = renderer.backend.device?.adapterInfo ?? renderer.backend.adapter?.info;
        return { vendor: info?.vendor, architecture: info?.architecture, fallback: info?.isFallbackAdapter,
          controls: e.closeFoliage?.() };
      });
      const problem = adapterProblem(machine, adapter);
      if (problem) throw new Error(problem);
      report.adapters[side] = adapter;
      let world = 'procedural';
      for (const [id, spec] of Object.entries(cfg.cases)) {
        if (options.case && id !== options.case) continue;
        const base = { ...poses.get(spec.pose), mode: 'fly', heightAboveGround: 1.7, fov: 68 };
        try {
          if (world !== base.world) {
            await page.evaluate(name => window.__worldVisualQa.loadWorld(name),base.world);
            world = base.world;
          }
          if (base.find === 'biome') Object.assign(base, await page.evaluate(tile => window.__worldVisualQa.findBiomeSurfacePose(tile),base.tileId));
          await prepareVisualPose(page, base, { timeoutMs: 300000 });
          if (spec.tier) {
            const pinned = targets.get(id);
            if (side === 'B' && !pinned) throw new Error('Missing reference target');
            const observed = await page.evaluate(findTarget, { tier: spec.tier, pinned });
            if (side === 'A') targets.set(id, observed);
          }
          const target = targets.get(id);
          if (spec.tier && !target) throw new Error('No pinned control placement');
          for (const distance of spec.distances ?? [0]) for (const angle of spec.angles ?? [0]) {
            const pose = { ...base };
            if (target) {
              pose.yaw = base.yaw + angle * Math.PI/180;
              const reach = target.radius + distance;
              pose.x = target.x + reach * Math.sin(pose.yaw);
              pose.z = target.z + reach * Math.cos(pose.yaw);
              const ground = await page.evaluate(p => {
                const t = window.__editor.terrainView, local = t.floatingOrigin.toRender(p.x,p.z);
                return t.getWorldHeight(local.x,local.z);
              },pose);
              pose.pitch = Math.atan2(target.y-ground-pose.heightAboveGround,reach);
              await prepareVisualPose(page, pose, { timeoutMs: 300000 });
            }
            for (const hour of spec.hours ?? [12]) for (const weather of spec.weather ?? ['off']) {
              const key = [id,distance,angle,hour,weather].join('-');
              const diagnostic = distance === spec.diagnosticDistance && !angle && hour === 12 && weather === 'off';
              await page.evaluate(async shot => {
                const qa = window.__worldVisualQa;
                await qa.setLighting(shot);
                await qa.settleLighting();
                await qa.resetWeatherState?.();
                if (shot.weather !== 'off') await qa.warmWeather(8);
                qa.setCaptureUi(true);
                qa.setAvatarVisible(false);
                qa.setVegetationLabTime(shot.clock);
              }, { pose: spec.pose, hour, weather, clock: cfg.clock });
              const image = await page.evaluateHandle(() => window.__editor.terrainView.renderer.domElement);
              const repeats = [];
              try {
                for (const mode of ['D00', ...(diagnostic ? cfg.diagnostics : [])]) {
                  await page.evaluate(async mode => {
                    const qa = window.__worldVisualQa;
                    qa.setDiagnosticMode(mode);
                    await qa.settle({ minimumMs: 500, timeoutMs: 120000 });
                    await qa.waitVegetationLabFrames({ frames: 32, timeoutMs: 120000 });
                    if (!document.hasFocus() || document.hidden) throw new Error('Capture lost focus');
                  }, mode);
                  const file = path.join(dir,key+'-'+mode+'.png');
                  await image.asElement().screenshot({ path: file });
                  if (mode === 'D00' && side === 'A') {
                    repeats.push((await buffer(file)).data);
                    for (let i = 1; i < 3; i++) {
                      const next = path.join(dir,key+'-repeat'+i+'.png');
                      await image.asElement().screenshot({ path: next });
                      repeats.push((await buffer(next)).data);
                    }
                  }
                }
              } finally {
                await image.dispose();
                await page.evaluate(() => window.__worldVisualQa.setDiagnosticMode('D00'));
              }
              if (diagnostic) diagnostics.add(key);
              const stats = await page.evaluate(() => window.__editor.stylizedSurface.foliageDetail?.stats ?? null);
              report.shots.push({ side, key, pose, target, stats, noise: repeats.length ? repeatNoise(repeats) : null });
            }
          }
          if (id === cfg.approach.case) {
            await collectApproach({ page, base, target, side, cfg, report, out: options.out });
          }
        } catch (error) { report.errors.push(side + '/' + id + ' ' + error.message); }
      }
      await page.close();
    }
    await contactSheet(options.out, report);
    for (const key of diagnostics) {
      const result = await compare(options.out,key,cfg);
      report.seams[key] = result;
      if (/^(shrub|crown)-/.test(key) && !(result.reduction >= cfg.seamReduction)) report.errors.push(key + ' seam target missed');
    }
  } finally { await browser?.close(); await release(); }
}
