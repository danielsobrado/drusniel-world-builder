import { decodeMacroAtlas } from '../import/AzgaarMacroWorldSource.js';
import { hexToRgbBytes } from '../tileCatalog.js';
import { clamp } from './worldMapRecords.js';

const OCEAN_SOURCE_ID = 0;
const OCEAN_DEEP = [32, 52, 92];
const OCEAN_SHALLOW = [86, 122, 168];
const UNKNOWN_BIOME = [90, 90, 90];
const LAND_HEIGHT_THRESHOLD = 20;

/** Write one ocean pixel, paler the shallower it is. */
function paintOcean(data, offset, height) {
  const depth = clamp(height / LAND_HEIGHT_THRESHOLD, 0, 1);
  for (let channel = 0; channel < 3; channel += 1) {
    const deep = OCEAN_DEEP[channel];
    data[offset + channel] = Math.round(deep + (OCEAN_SHALLOW[channel] - deep) * depth);
  }
}

/** Write one land pixel: its biome's colour, lighter the higher it is. */
function paintLand(data, offset, height, color) {
  const shade = clamp(0.78 + (height - LAND_HEIGHT_THRESHOLD) / 220, 0.72, 1.2);
  for (let channel = 0; channel < 3; channel += 1) {
    data[offset + channel] = Math.round(color[channel] * shade);
  }
}

/** Paint the coarse macro atlas, one pixel to a cell: biome colours shaded by height. */
export function paintWorldMapAtlas(baseTerrain) {
  const { heights, biomes } = decodeMacroAtlas(baseTerrain);
  const { width, height } = baseTerrain.atlas;
  const colorBySourceId = new Map(
    baseTerrain.biomes.map(({ sourceId, color }) => [sourceId, hexToRgbBytes(color)]),
  );
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d', { alpha: false });
  const image = context.createImageData(width, height);
  for (let index = 0; index < width * height; index += 1) {
    const sourceId = biomes[index];
    const offset = index * 4;
    if (sourceId === OCEAN_SOURCE_ID) paintOcean(image.data, offset, heights[index]);
    else paintLand(image.data, offset, heights[index], colorBySourceId.get(sourceId) ?? UNKNOWN_BIOME);
    image.data[offset + 3] = 255;
  }
  context.putImageData(image, 0, 0);
  return canvas;
}
