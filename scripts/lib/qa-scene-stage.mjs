/** Puts the page before a scene: a row that names a world, a site or a room, as config/screenshots.yaml describes them. */
import { townRoomPoses, townStreetPose } from './town-poses.mjs';

const LOAD_MS = 300_000, SETTLE_MS = 300_000, CLOCK_SECONDS = 600;

export function sceneKind(scene) {
  const kind = ['site', 'room', 'world'].find((key) => scene[key] !== undefined);
  if (!kind) throw new Error(`Scene "${scene.id}" names no site, room or world`);
  return kind;
}

/** Scenes that may share a page: one world or place each, so that nothing of the last one is left in the picture. */
export const scenePages = (scenes) => [...Map.groupBy(scenes, ({ kind, world, site, burg }) => [kind, kind === 'world' ? world : site ?? burg].join(' ')).values()];

export const sceneQuery = ({ site }, query = { qaVisual: '1', interiorGI: 'nearby' }) => new URLSearchParams({ ...query, ...(site && { location: site }) });

/** Opens the game for a scene and waits until it stands. @returns {Promise<{ name: string, real: boolean }>} the GPU */
export async function openScenePage(page, { url, query, site, loadMs = LOAD_MS }) {
  await page.goto(`${url}?${query}`, { waitUntil: 'commit' });
  await page.waitForFunction((site) => window.__worldVisualQa && window.__editor?.terrainView?.renderer
    && (!site || (window.__editor.locations.state === 'inside' && document.querySelector('.loading-overlay')?.hidden !== false)), site, { timeout: loadMs, polling: 250 });
  return page.evaluate(() => {
    const { backend } = window.__editor.terrainView.renderer, info = backend.device?.adapterInfo;
    return { name: [info?.vendor, info?.architecture].filter(Boolean).join(' '), real: backend.isWebGPUBackend === true && !info?.isFallbackAdapter };
  });
}

/** One for each kind of scene; each says in one line of script how to stand there again. */
/** Takes a pickaxe in hand and strikes what the camera looks at until it lies in pieces, for so many seconds at most; the dust then has two to settle. */
async function mineAhead(seconds) {
  const { mining: { mining }, inventoryStore: bag } = window.__editor, wait = (ms) => new Promise((done) => { setTimeout(done, ms); });
  if (!mining.tool.held) {
    if (!bag.getState().bagSlots.some((slot) => slot?.itemKey === 'pickaxe')) bag.addItem('pickaxe', 1);
    bag.equipItem({ kind: 'bag', index: bag.getState().bagSlots.findIndex((slot) => slot?.itemKey === 'pickaxe') });
  }
  for (let tries = 0; tries < 150 && !mining.ready; tries += 1) await wait(100);
  mining.press(true);
  for (const end = Date.now() + seconds * 1000; Date.now() < end && mining.state.pieces < 4;) await wait(50);
  mining.press(false);
  if (mining.state.pieces < 4) throw new Error('No rock was broken');
  await wait(2000);
}

export const TAKE_SCENE = {
  async world(page, { world, at, burg, along, yaw, hour, weather, mode, heightAboveGround, pitch, fov, mine }, { settleMs = SETTLE_MS } = {}) {
    if (world === 'ilondar') await page.evaluate(async () => { const qa = window.__worldVisualQa; if (qa.world !== 'ilondar') await qa.loadWorld('ilondar'); });
    const place = at ? { x: at[0], z: at[1], yaw } : await page.evaluate(townStreetPose, { burgId: burg, along });
    const pose = { world, mode, ...place, heightAboveGround, pitch, fov, hour, weather };
    await page.evaluate(async ({ pose, settle, clock }) => {
      const qa = window.__worldVisualQa;
      // A flying camera needs the ground under it settled first.
      if (pose.mode === 'fly') { await qa.goTo({ ...pose, mode: 'player', heightAboveGround: 1.7 }); await qa.settle({ timeoutMs: settle }); }
      await qa.goTo(pose);
      await qa.settle({ timeoutMs: settle });
      await qa.settleLighting();
      if (pose.weather !== 'off') await qa.warmWeather(8);
      await qa.replayVisualTime(clock);
    }, { pose, settle: settleMs, clock: CLOCK_SECONDS });
    if (mine) await page.evaluate(mineAhead, mine);
    return `await __worldVisualQa.goTo(${JSON.stringify(pose)})${mine ? `\n// Then mine the rock ahead until it breaks, with a pickaxe in hand.` : ''}`;
  },
  /** Without a pose, where the site's own entry puts the player. */
  async site(page, { site, pose, hour, weather }, { poses }) {
    if (pose === undefined) {
      await page.evaluate((light) => { window.__worldVisualQa.setLighting(light); }, { hour, weather });
      return `__worldVisualQa.setLighting(${JSON.stringify({ hour, weather })})`;
    }
    const [x, y, z, yaw, pitch] = poses[site]?.[pose] ?? [];
    if (x === undefined) throw new Error(`No pose "${pose}" of ${site} in config/qa/location-light.yaml`);
    const camera = { x, y, z, yaw, pitch };
    await page.evaluate(({ light, camera }) => { window.__worldVisualQa.setLighting(light); window.__editor.playerController.placeAt(camera); }, { light: { hour, weather }, camera });
    return `__worldVisualQa.setLighting(${JSON.stringify({ hour, weather })}); __editor.playerController.placeAt(${JSON.stringify(camera)})`;
  },
  /** `room` is a building's number, or its kind for the first such one a player can enter. */
  async room(page, { burg, room, pose, hour, weather }) {
    const { settlementId, rooms: [{ index, poses: cameras }] } = await page.evaluate(townRoomPoses, { burgId: burg, wanted: [`${room}`] });
    await page.evaluate((street) => window.__worldVisualQa.cut(street), cameras.street);
    await page.waitForFunction((id) => { const town = window.__editor.terrainView.settlementView?.sites.get(id); return town?.pavingReady && town.roomIndex; }, settlementId, { timeout: 90_000, polling: 100 });
    await page.evaluate((door) => window.__worldVisualQa.cut(door), cameras.threshold);
    await page.waitForFunction((index) => { const s = window.__worldVisualQa.interiorConstructionStatus(); return s.phase === 'visible' && s.buildingIndex === index; }, index, { timeout: 30_000, polling: 100 });
    await page.evaluate(async ({ light, camera }) => { await window.__worldVisualQa.setLighting(light); await window.__worldVisualQa.cut(camera); }, { light: { hour, weather }, camera: cameras[pose] });
    return `await __worldVisualQa.loadStillmeadow(${burg}); await __worldVisualQa.setLighting(${JSON.stringify({ hour, weather })}); await __worldVisualQa.cut(${JSON.stringify(cameras[pose])})`;
  },
};
