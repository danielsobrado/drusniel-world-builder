import config from './VisualFinish.generated.js';
import { crown, defaultFinish } from './CrownFinish.generated.js';

export { crown };
export const { grass, town } = config;

export function resolveFinish(search) {
  const params = new URLSearchParams(search);
  const choice = params.get('finish');
  const enabled = (['realistic', 'drusniel'].includes(choice) ? choice : defaultFinish) === 'drusniel';
  const flag = key => ['0', '1'].includes(params.get(key)) ? params.get(key) === '1' : enabled;
  const labGrass = params.get('labGrass');
  const group = Number(params.get('grassGroup'));
  return Object.freeze({
    enabled, crowns: flag('crowns'), edges: flag('crownFilter'), woodland: flag('woodland'), blades: flag('blades'),
    transitions: flag('grassFade'), segments: flag('grassDetail'), envelope: flag('envelope'),
    meadow: labGrass === null ? grass.lab.enabled : labGrass !== '0',
    group: grass.groups.includes(group) ? group : null,
    air: flag('finishAir'), palette: flag('palette'), craft: flag('craft'), panes: flag('panes'), rooms: flag('rooms'),
  });
}

export const finish = resolveFinish(globalThis.location?.search ?? '');

export function paletteFor(realm) {
  return Object.hasOwn(config.regions, realm) ? config.regions[realm] : config.regions.village;
}

export function pigmentFor(id, family) {
  return config.palettes[id]?.paint?.[family];
}

export function meadowTrial(lod, clump, trial = finish) {
  const grouping = trial.group === null ? clump : { ...clump, blades: trial.group, maxDetail: 8 };
  if (!trial.segments) return { lod, clump: grouping };
  const bands = Object.entries(lod).map(([key, band]) => [
    key, Object.freeze({ ...band, detail: Math.min(grass.detail, band.detail) }),
  ]);
  return { lod: Object.freeze(Object.fromEntries(bands)), clump: grouping };
}

export function finishUrl(href, name) {
  const url = new URL(href);
  for (const key of ['crowns', 'crownFilter', 'woodland', 'blades', 'grassGroup', 'grassFade', 'grassDetail', 'finishAir', 'palette', 'envelope', 'craft', 'panes', 'rooms']) {
    url.searchParams.delete(key);
  }
  url.searchParams.set('finish', name);
  return url.href;
}

const climateTints = Object.entries(config.climate).map(([climate, id]) => {
  const hex = config.palettes[id].air;
  const rgb = [1, 3, 5].map(i => Number.parseInt(hex.slice(i, i + 2), 16) / 255);
  const mean = rgb[0] * 0.2126 + rgb[1] * 0.7152 + rgb[2] * 0.0722;
  return [climate, ...rgb.map(value => mean ? (value / mean - 1) * config.airShare : 0)];
});

/** Preserve luminance as the sky's own climate weights move across a boundary. */
export function climateAccent(weights) {
  const tint = [1, 1, 1];
  for (const [climate, red, green, blue] of climateTints) {
    const weight = weights[climate];
    if (!(weight > 0)) continue;
    tint[0] += red * weight;
    tint[1] += green * weight;
    tint[2] += blue * weight;
  }
  return tint;
}
