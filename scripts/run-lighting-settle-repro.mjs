/**
 * Lighting settle repro: usage `node scripts/run-lighting-settle-repro.mjs <url>`.
 * Repeats core-deciduous 12 -> 18.6 -> 21 and records the night frame's luma with the
 * lighting state the look report does not keep, to find what makes nights bimodal.
 */
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';
import sharp from 'sharp';
import { prepareVisualPose } from './lib/world-visual-prepare-pose.mjs';
import { captureWorldCanvas } from './lib/world-visual-canvas.mjs';
const url = process.argv[2];
if (!url) throw new Error('Usage: node scripts/run-lighting-settle-repro.mjs <url>');
await mkdir('tmp/lighting-settle-repro', { recursive: true });
const pose = { id: 'core-deciduous', world: 'procedural', x: 8693, z: 15741, yaw: 0, pitch: -0.08, mode: 'player', heightAboveGround: 1.7, fov: 68 };
const browser = await chromium.launch({ headless: false, args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--use-angle=default',
  '--disable-features=CalculateNativeWinOcclusion', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding'] });
const page = await browser.newPage({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 });
page.setDefaultTimeout(300000);
page.on('pageerror', (error) => console.error('pageerror', error.stack ?? error.message));
page.on('console', (message) => { if (message.type() === 'error' || message.type() === 'warning') console.error(message.type(), message.text().slice(0, 300)); });
await page.goto(`${url}/?qaVisual=1`, { waitUntil: 'domcontentloaded', timeout: 600000 });
await page.waitForFunction(() => !!window.__worldVisualQa, null, { timeout: 600000 });
const state = () => page.evaluate(async () => {
  const { foliageLight } = await import('/src/editor/stylized/forest/foliageLight.js');
  const e = window.__editor, sky = e.stylizedSurface.skyView, r = e.terrainView.renderer, fog = e.terrainView.scene.fog;
  const c = (x) => x ? x.toArray().map((v) => +v.toFixed(4)) : null;
  const out = { exposure: r.toneMappingExposure, hemi: sky.hemisphere?.intensity, hemiColor: c(sky.hemisphere?.color), dir: sky.directional?.intensity,
    fogDensity: fog?.density, fogColor: c(fog?.color), envI: e.terrainView.scene.environmentIntensity };
  const looks = e.skyLooks, cycle = e.dayNightCycle;
  Object.assign(out, { blendKey: looks?.blendKey, preset: looks?.preset, progress: looks?.progress,
    lookDir: looks?.current?.directionalIntensity, hour: cycle?.hour ?? cycle?.state?.hour, paused: cycle?.paused,
    sunElevation: looks?.current?.sunElevation, sameSky: looks?.skyView === sky, skyLookDir: sky.look?.directionalIntensity,
    isolation: JSON.stringify(sky.isolation), saved: !!window.__worldVisualQa?.visualDiagnostics?.savedLightState,
    looksSkyDir: looks?.skyView?.directional?.intensity, sameLight: looks?.skyView?.directional === sky.directional,
    sceneDirs: (() => { const a = []; e.terrainView.scene.traverse((o) => { if (o.isDirectionalLight) a.push(+o.intensity.toFixed(3) + (o === sky.directional ? '*' : '')); }); return a.join(','); })() });
  for (const [k, u] of Object.entries(foliageLight)) if (u && 'value' in u) out['fl.' + k] = typeof u.value === 'number' ? +u.value.toFixed(4) : c(u.value);
  return out;
});
for (let i = 0; i < 6; i += 1) {
  for (const hour of [12, 18.6, 21]) {
    await page.evaluate((h) => window.__worldVisualQa.setLighting({ hour: h, weather: 'off' }), hour);
    await prepareVisualPose(page, pose, { minimumMs: 6000, timeoutMs: 300000 });
    await page.evaluate((h) => window.__worldVisualQa.setLighting({ hour: h, weather: 'off' }), hour);
    await page.evaluate(() => window.__worldVisualQa.settleLighting());
    await page.evaluate(() => { const q = window.__worldVisualQa; q.setCaptureUi(true); q.setAvatarVisible(false); q.setVegetationLabTime(600); });
    await page.waitForTimeout(1500);
    const file = `tmp/lighting-settle-repro/${i}-${hour}.png`;
    await captureWorldCanvas(page, file);
    const s = await state();
    await page.evaluate(() => window.__worldVisualQa.setVegetationLabTime(null));
    const { data } = await sharp(file).removeAlpha().resize(160, 90).raw().toBuffer({ resolveWithObject: true });
    let sum = 0; for (let p = 0; p < data.length; p += 3) sum += 0.2126 * data[p] + 0.7152 * data[p + 1] + 0.0722 * data[p + 2];
    console.log(JSON.stringify({ i, hour, mean: +(sum / (data.length / 3)).toFixed(1), ...s }));
  }
}
await browser.close();
