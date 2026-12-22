import { FIXTURE_SCENES, fixtureSceneId } from './fixtureScene.mjs';
import { FIXTURE_REGIONS } from './fixturePixels.mjs';

/** `scene@hour`, the fixture driver's shot key (`--scenes occlusion@9,open-doorway@12`). */
export function fixtureShotKey(shot) {
  return `${fixtureSceneId(shot)}@${shot.hour}`;
}

export function parseFixtureShots(text) {
  const shots = String(text ?? '').split(',').map(item => item.trim()).filter(Boolean).map(item => {
    const [scene, hourText, extra] = item.split('@');
    const hour = Number(hourText);
    if (extra !== undefined || !FIXTURE_SCENES[scene] || !hourText || !Number.isFinite(hour) || hour < 0 || hour >= 24) {
      throw new Error(`Bad fixture shot ${item}: expected scene@hour with a scene of ${Object.keys(FIXTURE_SCENES).join(', ')}.`);
    }
    return { scene, hour, key: `${scene}@${hour}` };
  });
  if (!shots.length) throw new Error('Name at least one fixture shot (--scenes scene@hour,...).');
  if (new Set(shots.map(shot => shot.key)).size !== shots.length) throw new Error('Duplicate fixture shot.');
  return shots;
}

/** File-safe name of a shot key. */
export const fixtureShotFile = key => key.replace('@', '-');

const MASK_COLOURS = [[0, 0, 0], [255, 240, 120], [60, 200, 60], [200, 40, 40], [255, 200, 255], [40, 120, 40], [120, 20, 20], [80, 160, 255],
  [255, 150, 40], [200, 120, 255]];

/** RGB mask image of the labels (code 0 black), for the evidence gallery. */
export function maskRgb(labels) {
  if (MASK_COLOURS.length !== FIXTURE_REGIONS.length + 1) throw new Error('Mask palette out of step with the regions.');
  const rgb = new Uint8Array(labels.length * 3);
  for (let i = 0; i < labels.length; i++) rgb.set(MASK_COLOURS[labels[i]], i * 3);
  return rgb;
}
