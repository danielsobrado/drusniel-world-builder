/** Every scene the flicker check can open, from the tables other tools already keep, so that a new row there is checked too. */
import { sceneKind } from '../qa-scene-stage.mjs';

/** One scene for each pose of every location; a location without poses is seen from its own entry. */
function locationRows(sites, poses) {
  return Object.entries(sites).flatMap(([site, { showcase }]) => (showcase ? Object.keys(poses[site] ?? { entry: null }).map((pose) => [
    `${site}.${pose}`, { site, ...(poses[site] && { pose }) },
  ]) : []));
}

const buildingRows = ({ burgs, kinds, poses }) => burgs.flatMap((burg) => kinds.flatMap((room) => poses.map((pose) => [`${room}-${pose}.${burg}`, { burg, room, pose }])));

const placeOf = ({ kind, site, pose, burg, room, world, at, along, hour, weather, mode }) => JSON.stringify([kind, site ?? null, pose ?? null, burg ?? null, room ?? null, world ?? null, at ?? null, along ?? null, hour, weather, mode]);

/**
 * @param {object} tables
 * @param {object} tables.screenshots config/screenshots.yaml
 * @param {object} tables.locations `sites` of config/instanced-locations.yaml
 * @param {object} tables.poses `sites` of config/qa/location-light.yaml
 * @param {object} tables.buildings `buildings` of config/qa/flicker.yaml
 */
export function flickerScenes({ screenshots, locations, poses, buildings }) {
  const seen = new Set();
  return [...buildingRows(buildings), ...Object.entries(screenshots.scenes), ...locationRows(locations, poses)].flatMap(([id, row]) => {
    const { shows: _shows, ...scene } = { id, ...screenshots.defaults, ...row };
    scene.kind = sceneKind(scene);
    const place = placeOf(scene);
    if (seen.has(place)) return [];
    seen.add(place);
    return [scene];
  });
}

/** @param {string} [wanted] ids with a comma between, `*` for any letters, e.g. `town-*,showcase-stonehold-hall.*` */
export function chooseScenes(scenes, wanted) {
  if (!wanted) return scenes;
  const chosen = new Set();
  for (const pattern of wanted.split(',')) {
    const match = new RegExp(`^${pattern.split('*').map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`);
    const found = scenes.filter(({ id }) => match.test(id));
    if (!found.length) throw new Error(`No scene "${pattern}". --list names them all.`);
    found.forEach((scene) => chosen.add(scene));
  }
  return scenes.filter((scene) => chosen.has(scene));
}
