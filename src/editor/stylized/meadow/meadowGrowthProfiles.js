import { resolveMeadowForm } from './meadowBotany.js';
import {
  DEFAULT_MEADOW_SHAPE,
  MEADOW_PLANT_SHAPES,
  meadowShapeId,
  resolveShapeTable,
} from './meadowGrassShapes.js';
import { resolveMeadowStand } from './meadowStandProfiles.js';
import { resolveMeadowMicrohabitat } from './meadowMicrohabitat.js';
export const MAX_MEADOW_GROWTH_PROFILES = 16;
export const meadowGrowthSignature = profile => JSON.stringify([
  profile.shortHeight, profile.tallHeight, profile.width, profile.density,
  profile.patchMeters, profile.shape, profile.areaStyle,
  profile.accents, profile.stand, profile.microhabitat, profile.form,
]);
const GROWTH_KEYS = new Set([
  'shortHeight', 'tallHeight', 'width', 'density', 'patchMeters',
  'shape', 'areaStyle', 'accents', 'stand', 'microhabitat', 'form',
]);
const ACCENT_KEYS = new Set(['shape', 'share', 'height', 'width']);
const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value);

const row = (shortHeight,tallHeight,width,density,patchMeters,shape='slender',areaStyle=1) =>
  Object.freeze({shortHeight,tallHeight,width,density,patchMeters,shape,areaStyle});
export const MEADOW_GROWTH_DEFAULTS = Object.freeze({
  0:row(0,0,0,0,12),1:row(0,0,0,0,12),2:row(0,0,0,0,12),
  3:row(.25,.85,.050,.62,8),4:row(.24,.82,.045,.92,17),
  5:row(.16,.50,.060,.85,11,'broadleaf',.6),6:row(.16,.44,.042,.85,10,'slender',.85),
  7:row(.14,.48,.065,.45,12,'broadleaf',.25),8:row(.18,.52,.062,.78,10,'broadleaf',.3),
  9:row(.13,.34,.050,.80,12,'slender',.7),10:row(.06,.16,.028,.28,7,'slender',.8),
  11:row(0,0,0,0,12),12:row(.14,.60,.045,.50,5,'reed',.2),
});
function validate(source,path) {
  if (!isRecord(source)) throw new Error(`Invalid editor configuration: ${path} must be an object.`);
  for (const key of Object.keys(source)) {
    if (!GROWTH_KEYS.has(key)) throw new Error(`Invalid editor configuration: ${path}.${key} is unknown.`);
  }
  const p={...source};
  for(const key of ['shortHeight','tallHeight','width','density','patchMeters']) {
    if(!Number.isFinite(p[key]) || p[key]<0)throw new Error(`Invalid editor configuration: ${path}.${key} must be finite and nonnegative.`);
  }
  if(p.tallHeight<p.shortHeight)throw new Error(`Invalid editor configuration: ${path}.tallHeight must be at least shortHeight.`);
  if(!Number.isFinite(p.areaStyle)||p.areaStyle<0||p.areaStyle>1)throw new Error(`Invalid editor configuration: ${path}.areaStyle must be in [0,1].`);
  if(p.density>1)throw new Error(`Invalid editor configuration: ${path}.density must be in [0,1].`);
  if(p.density>0 && p.width<=0)throw new Error(`Invalid editor configuration: ${path}.width must be positive for nonzero density.`);
  if(p.patchMeters<2||p.patchMeters>64)throw new Error(`Invalid editor configuration: ${path}.patchMeters must be in [2,64].`);
  if(!['slender','reed','broadleaf'].includes(p.shape))throw new Error(`Invalid editor configuration: ${path}.shape is unknown.`);
  if (p.form !== undefined) p.form = resolveMeadowForm(p.form, `${path}.form`);
  if (p.stand !== undefined) p.stand = resolveMeadowStand(p.stand, `${path}.stand`);
  if (p.microhabitat !== undefined) {
    p.microhabitat = resolveMeadowMicrohabitat(p.microhabitat, `${path}.microhabitat`);
  }
  if(p.accents!==undefined) {
    if(!Array.isArray(p.accents)||p.accents.length>2)throw new Error(`Invalid editor configuration: ${path}.accents must list at most two plants.`);
    p.accents=Object.freeze(p.accents.map((accent,i)=>{
      const at=`${path}.accents.${i}`;
      if (!isRecord(accent)) throw new Error(`Invalid editor configuration: ${at} must be an object.`);
      for (const key of Object.keys(accent)) {
        if (!ACCENT_KEYS.has(key)) throw new Error(`Invalid editor configuration: ${at}.${key} is unknown.`);
      }
      const {shape,share,height=1,width=1}=accent;
      if(!Object.hasOwn(MEADOW_PLANT_SHAPES, shape))throw new Error(`Invalid editor configuration: ${at}.shape is unknown.`);
      if(!Number.isFinite(share)||share<=0||share>.45)throw new Error(`Invalid editor configuration: ${at}.share must be in (0,0.45].`);
      if(!Number.isFinite(height)||height<.3||height>2.5)throw new Error(`Invalid editor configuration: ${at}.height must be in [0.3,2.5].`);
      if(!Number.isFinite(width)||width<.3||width>4)throw new Error(`Invalid editor configuration: ${at}.width must be in [0.3,4].`);
      return Object.freeze({shape,share,height,width});
    }));
  }
  return Object.freeze(p);
}
/** Index zero is grassland fallback. Exact records deduplicate in ascending ID order. */
export function resolveMeadowGrowth(source={},path='stylizedSurface.grass.meadow.growth',shapeSource=null,previous=null) {
  if (!isRecord(source)) throw new Error(`Invalid editor configuration: ${path} must be an object.`);
  for (const key of Object.keys(source)) {
    if (key !== 'byTileId') throw new Error(`Invalid editor configuration: ${path}.${key} is unknown.`);
  }
  if (source.byTileId !== undefined && !isRecord(source.byTileId)) {
    throw new Error(`Invalid editor configuration: ${path}.byTileId must be an object.`);
  }
  const base=previous?.byTileId??MEADOW_GROWTH_DEFAULTS;
  const byId={...base};
  const explicitShapes = new Set();
  for(const [key,value] of Object.entries(source?.byTileId??{})) {
    const id=Number(key);
    if(!Number.isInteger(id)||id<0||id>255)throw new Error(`Invalid editor configuration: ${path}.byTileId.${key} is not a terrain ID.`);
    if (!isRecord(value)) throw new Error(`Invalid editor configuration: ${path}.byTileId.${key} must be an object.`);
    if (Object.hasOwn(value, 'shape')) explicitShapes.add(id);
    byId[id]=validate({...(base[id]??base[4]),...value},`${path}.byTileId.${key}`);
  }
  if (shapeSource !== null && previous === null) {
    const shapePath = 'stylizedSurface.grass.meadow.shapes';
    if (!isRecord(shapeSource)) throw new Error(`Invalid editor configuration: ${shapePath} must be an object.`);
    for (const key of Object.keys(shapeSource)) {
      if (key !== 'default' && key !== 'byTileId') {
        throw new Error(`Invalid editor configuration: ${shapePath}.${key} is unknown.`);
      }
    }
    if (shapeSource.byTileId !== undefined && !isRecord(shapeSource.byTileId)) {
      throw new Error(`Invalid editor configuration: ${shapePath}.byTileId must be an object.`);
    }
    const baseShape = shapeSource.default ?? DEFAULT_MEADOW_SHAPE;
    resolveShapeTable(shapeSource.byTileId, baseShape);
    for (const [tile, shape] of Object.entries(shapeSource.byTileId ?? {})) {
      const id = Number(tile);
      if (!explicitShapes.has(id)) {
        byId[id] = validate({
          ...(byId[id] ?? MEADOW_GROWTH_DEFAULTS[4]), shape,
        }, `${path}.byTileId.${tile}`);
      }
    }
  }
  const fallback = shapeSource === null ? byId[4] : {
    ...byId[4], shape: shapeSource.default ?? DEFAULT_MEADOW_SHAPE,
  };
  const profiles=[validate(fallback,`${path}.byTileId.4`)],table=new Uint8Array(256),shapes=new Uint8Array(256);
  const signature = meadowGrowthSignature;
  // An accent plant may stand taller or wider than its stand: page bounds must cover it.
  const reach=(p,key)=>Math.max(1,...(p.accents??[]).map(accent=>accent[key]));
  const indices=new Map([[signature(profiles[0]),0]]);
  shapes.fill(meadowShapeId(profiles[0].shape));
  for(const id of Object.keys(byId).map(Number).sort((a,b)=>a-b)) {
    const p=validate(byId[id],`${path}.byTileId.${id}`),key=signature(p);
    byId[id]=p;
    if(!indices.has(key)) {
      if(profiles.length===MAX_MEADOW_GROWTH_PROFILES)throw new Error(`Invalid editor configuration: ${path} exceeds ${MAX_MEADOW_GROWTH_PROFILES} profiles.`);
      indices.set(key,profiles.length);profiles.push(p);
    }
    table[id]=indices.get(key);shapes[id]=meadowShapeId(p.shape);
  }
  return Object.freeze({byTileId:Object.freeze(byId),profiles:Object.freeze(profiles),table,shapes,
    revision:profiles.map(signature).join('|')+':'+Array.from(table).join(','),
    maxHeight:Math.max(...profiles.map(p=>p.tallHeight*reach(p,'height'))),maxWidth:Math.max(...profiles.map(p=>p.width*reach(p,'width')))});
}
