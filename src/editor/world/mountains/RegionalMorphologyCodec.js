import { decodeMacroField, encodeMacroField } from '../../import/MacroAtlasCodec.js';

export const REGIONAL_MORPHOLOGY_ENCODING = 'morphology-f32-v1';
export const MORPHOLOGY_FIELDS = Object.freeze(['elevation', 'slope', 'curvature', 'drainage', 'talus']);
const MAX_TILE_SAMPLES = 4_194_304;

export function validateEncodedMorphologyTile(tile) {
  if (tile?.encoding !== REGIONAL_MORPHOLOGY_ENCODING
      || !Number.isSafeInteger(tile.width) || !Number.isSafeInteger(tile.height)
      || tile.width < 2 || tile.height < 2 || tile.width * tile.height > MAX_TILE_SAMPLES
      || !Number.isFinite(tile.originX) || !Number.isFinite(tile.originZ)
      || !Number.isFinite(tile.spacingMeters) || tile.spacingMeters <= 0
      || !Number.isSafeInteger(tile.generatorVersion) || tile.generatorVersion < 1
      || typeof tile.cacheKey !== 'string' || !tile.cacheKey) {
    throw new Error('Invalid encoded regional morphology tile.');
  }
  const length = tile.width * tile.height;
  for (const name of MORPHOLOGY_FIELDS) {
    const field = tile.fields?.[name];
    if (field?.type !== 'u32' || field.length !== length || typeof field.data !== 'string') {
      throw new Error(`Invalid encoded morphology field: ${name}.`);
    }
  }
  return tile;
}

/** Reuses the atlas codec while preserving every Float32 bit, including signed zero. */
export function encodeRegionalMorphologyTile(tile) {
  const fields = {};
  for (const name of MORPHOLOGY_FIELDS) {
    const values = tile[name];
    if (!(values instanceof Float32Array) || values.length !== tile.width * tile.height) {
      throw new Error(`Invalid morphology field: ${name}.`);
    }
    if (!values.every(Number.isFinite)) throw new Error(`Non-finite morphology field: ${name}.`);
    fields[name] = encodeMacroField(new Uint32Array(values.buffer, values.byteOffset, values.length), 'u32');
  }
  return validateEncodedMorphologyTile({
    encoding: REGIONAL_MORPHOLOGY_ENCODING,
    generatorVersion: tile.generatorVersion,
    cacheKey: tile.cacheKey,
    width: tile.width,
    height: tile.height,
    originX: tile.originX,
    originZ: tile.originZ,
    spacingMeters: tile.spacingMeters,
    fields,
  });
}

export function decodeRegionalMorphologyTile(tile) {
  validateEncodedMorphologyTile(tile);
  const fields = {};
  for (const name of MORPHOLOGY_FIELDS) {
    const words = decodeMacroField(tile.fields[name], 'u32');
    const values = new Float32Array(words.buffer, words.byteOffset, words.length);
    if (!values.every(Number.isFinite)) throw new Error(`Non-finite morphology field: ${name}.`);
    fields[name] = values;
  }
  return fields;
}
