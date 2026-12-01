export const TEXTURE_CATEGORIES = Object.freeze([
  'All',
  'Rock & Stone',
  'Masonry & Roads',
  'Wood & Bark',
  'Ground & Snow',
  'CC0 Noise',
  'Imported',
]);

function pbrTriplet(id, label, category, basePath, dataSuffix = 'rough', dataRoleHint = 'R: Roughness') {
  const isArm = dataSuffix === 'arm';
  const dataId = id === 'basalt' ? 'basalt-roughness' : `${id}-${isArm ? 'arm' : 'roughness'}`;
  const dataLabel = isArm ? `${label} · ARM` : `${label} · roughness`;
  return [
    { id: `${id}-color`, label: `${label} · color`, url: `${basePath}-color.webp`, category, role: 'color', pbrSet: id },
    { id: dataId, label: dataLabel, url: `${basePath}-${dataSuffix}.webp`, category, role: 'data', channels: dataRoleHint, pbrSet: id },
    { id: `${id}-normal`, label: `${label} · normal`, url: `${basePath}-normal.webp`, category, role: 'normal', pbrSet: id },
  ];
}

export const MATERIAL_TEXTURES = Object.freeze([
  // Rock & Stone (Poly Haven / AmbientCG CC0)
  ...pbrTriplet('basalt', 'Basalt', 'Rock & Stone', 'assets/textures/locations/basalt'),
  ...pbrTriplet('granite', 'Granite', 'Rock & Stone', 'assets/textures/locations/granite'),
  ...pbrTriplet('cave-rock', 'Cave Rock', 'Rock & Stone', 'assets/textures/locations/cave-rock'),
  ...pbrTriplet('dressed-stone', 'Dressed Stone', 'Rock & Stone', 'assets/textures/locations/dressed-stone'),
  ...pbrTriplet('stone-rock', 'Field Stone', 'Rock & Stone', 'assets/textures/settlement/stone-rock', 'arm', 'R: AO · G: Rough · B: Metal'),
  ...pbrTriplet('stone-rubble', 'Rubble Stone', 'Rock & Stone', 'assets/textures/settlement/stone-rubble', 'arm', 'R: AO · G: Rough · B: Metal'),
  ...pbrTriplet('iron', 'Forged Iron', 'Rock & Stone', 'assets/textures/locations/iron'),

  // Masonry & Roads (CC0)
  ...pbrTriplet('slate', 'Slate', 'Masonry & Roads', 'assets/textures/settlement/flag-slate', 'arm', 'R: AO · G: Rough · B: Metal'),
  ...pbrTriplet('flag-monastery', 'Monastery Flagstone', 'Masonry & Roads', 'assets/textures/settlement/flag-monastery', 'arm', 'R: AO · G: Rough · B: Metal'),
  ...pbrTriplet('cobble-mossy', 'Mossy Cobble', 'Masonry & Roads', 'assets/textures/settlement/cobble-mossy', 'arm', 'R: AO · G: Rough · B: Metal'),
  ...pbrTriplet('cobble-dark', 'Dark Cobble', 'Masonry & Roads', 'assets/textures/settlement/cobble-dark', 'arm', 'R: AO · G: Rough · B: Metal'),
  ...pbrTriplet('brick-castle', 'Castle Brick', 'Masonry & Roads', 'assets/textures/settlement/brick-castle', 'arm', 'R: AO · G: Rough · B: Metal'),
  ...pbrTriplet('brick-weathered', 'Weathered Brick', 'Masonry & Roads', 'assets/textures/settlement/brick-weathered', 'arm', 'R: AO · G: Rough · B: Metal'),
  ...pbrTriplet('plaster-lime', 'Lime Plaster', 'Masonry & Roads', 'assets/textures/settlement/plaster-lime', 'arm', 'R: AO · G: Rough · B: Metal'),
  ...pbrTriplet('roof-slate', 'Roof Slate', 'Masonry & Roads', 'assets/textures/settlement/roof-slate', 'arm', 'R: AO · G: Rough · B: Metal'),
  ...pbrTriplet('roof-clay', 'Clay Roof Tile', 'Masonry & Roads', 'assets/textures/settlement/roof-clay', 'arm', 'R: AO · G: Rough · B: Metal'),

  // Wood & Bark (CC0)
  ...pbrTriplet('planks', 'Timber Planks', 'Wood & Bark', 'assets/textures/locations/planks'),
  ...pbrTriplet('timber-beam', 'Hewn Timber', 'Wood & Bark', 'assets/textures/settlement/timber-beam', 'arm', 'R: AO · G: Rough · B: Metal'),
  { id: 'bark-pine-color', label: 'Pine Bark · color', url: 'assets/textures/bark/scans/pine-albedo-height.png', category: 'Wood & Bark', role: 'color', channels: 'RGB: Color · A: Height', pbrSet: 'bark-pine' },
  { id: 'bark-pine-normal', label: 'Pine Bark · normal', url: 'assets/textures/bark/scans/pine-normal-roughness.png', category: 'Wood & Bark', role: 'normal', channels: 'RGB: Normal · A: Rough', pbrSet: 'bark-pine' },
  { id: 'bark-beech-color', label: 'Beech Bark · color', url: 'assets/textures/bark/scans/beech-albedo-height.png', category: 'Wood & Bark', role: 'color', channels: 'RGB: Color · A: Height', pbrSet: 'bark-beech' },
  { id: 'bark-beech-normal', label: 'Beech Bark · normal', url: 'assets/textures/bark/scans/beech-normal-roughness.png', category: 'Wood & Bark', role: 'normal', channels: 'RGB: Normal · A: Rough', pbrSet: 'bark-beech' },
  { id: 'bark-spruce-color', label: 'Spruce Bark · color', url: 'assets/textures/bark/scans/spruce-albedo-height.png', category: 'Wood & Bark', role: 'color', channels: 'RGB: Color · A: Height', pbrSet: 'bark-spruce' },

  // Ground & Snow (CC0)
  ...pbrTriplet('earth-dry', 'Dry Earth', 'Ground & Snow', 'assets/textures/settlement/earth-dry', 'arm', 'R: AO · G: Rough · B: Metal'),
  ...pbrTriplet('ice', 'Glacier Ice', 'Ground & Snow', 'assets/textures/locations/ice'),
  ...pbrTriplet('ice-cracks', 'Cracked Ice', 'Ground & Snow', 'assets/textures/locations/ice-cracks'),
  { id: 'snow-color', label: 'Snow · color', url: 'assets/textures/snow/snow007c_color_1k.jpg', category: 'Ground & Snow', role: 'color', pbrSet: 'snow' },
  { id: 'snow-data', label: 'Snow · AO / rough / height', url: 'assets/textures/snow/snow007c_ao_rough_height_1k.jpg', category: 'Ground & Snow', role: 'data', channels: 'R: AO · G: Rough · B: Height', pbrSet: 'snow' },
  { id: 'snow-normal', label: 'Snow · normal', url: 'assets/textures/snow/snow007c_normal_gl_1k.jpg', category: 'Ground & Snow', role: 'normal', pbrSet: 'snow' },

  // CC0 Noise Masks (Screaming Brain Studios CC0)
  {
    id: 'noise-fracture',
    label: 'CC0 Fracture Noise (R:Cracks G:Vein B:Voronoi)',
    url: 'assets/textures/noise/material-lab-fracture-rgb.png',
    category: 'CC0 Noise',
    role: 'data',
    channels: 'R: Cracks · G: Vein · B: Voronoi',
  },
  {
    id: 'noise-organic',
    label: 'CC0 Organic Noise (R:Perlin G:Turb B:Marble)',
    url: 'assets/textures/noise/material-lab-organic-rgb.png',
    category: 'CC0 Noise',
    role: 'data',
    channels: 'R: Perlin · G: Turbulence · B: Marble',
  },
  {
    id: 'noise-deadwood',
    label: 'CC0 Wood Grain Noise',
    url: 'assets/textures/noise/deadwood-noise.png',
    category: 'CC0 Noise',
    role: 'data',
    channels: 'R/G/B: Grain Masks',
  },
]);

/** Infer workshop upload kind ('albedo' | 'normal' | 'orm' | 'height') from a filename. */
export function inferTextureImportKind(filename, fallback = 'albedo') {
  const lower = String(filename ?? '').toLowerCase();
  if (/(^|[_\-.])(normal|norm|nrm|nor|bump)([_\-.]|$)/.test(lower)) return 'normal';
  if (/(^|[_\-.])(height|disp|displacement)([_\-.]|$)/.test(lower)) return 'height';
  if (/(^|[_\-.])(rough|roughness|arm|orm|ao|ambient|metal|metallic|mask|noise|spec)([_\-.]|$)/.test(lower)) return 'orm';
  if (/(^|[_\-.])(color|colour|albedo|basecolor|diff|diffuse)([_\-.]|$)/.test(lower)) return 'albedo';
  return fallback;
}

export function roleForImportKind(kind) {
  if (kind === 'normal') return 'normal';
  if (kind === 'albedo') return 'color';
  return 'data';
}

export function nodeKindForRole(role) {
  if (role === 'normal') return 'textureNormal';
  if (role === 'color') return 'textureColor';
  return 'textureChannel';
}
