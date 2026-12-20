import { craft } from './settings.generated.js';
import { finishFor, patina, seedOf } from './finish.js';
import { families, PrototypeCache } from './Prototype.js';

const cache = new PrototypeCache();
let generatedTriangles = 0, peakRoomTriangles = 0;
const unitScale = [1,1,1];

export function startCraftRoom(builder, building, detailed) {
  builder.craftRoom = { finish:building.craftFinish ?? finishFor(building), detailed,
    remaining:craft.limits.detailedPieces, triangles:0 };
}

export function craftStats() {
  const { hits, misses, evictions, bytes, entries } = cache;
  return { hits, misses, evictions, bytes, prototypes:entries.size, generatedTriangles, peakRoomTriangles };
}

function emit(b,type,p,x,y,z,scale = unitScale,yaw = 0,links = 0) {
  const room = b.craftRoom;
  if (!room || !room.remaining || !craft.groups[families[type]]) return false;
  const f = room.finish;
  const seed = seedOf(f.id, f.heritage, type, p.x, p.z, p.y, p.hue, links);
  const near = Boolean(room.detailed && ['chest','firewood','bed'].includes(type));
  const prototype = cache.get(type,seed,near,Boolean(p.fur),links);
  const palette = craft.profiles;
  for (const mesh of prototype.parts) {
    const dye = palette.dyes[(p.hue ?? f.heritage) % palette.dyes.length];
    const raw = mesh.color === 'dye' ? dye : palette[mesh.color];
    const tint = patina(raw,f,{ contact:mesh.color === 'steel' || mesh.color === 'brass' ? 1 : 0,
      foot:type === 'rug' || type === 'firewood' ? 0.8 : 0, heat:type === 'chain' ? 0.8 : 0,
      grain:mesh.slot === 'wood' ? f.quality-0.5 : 0 });
    b.use(mesh.slot).mesh(mesh,x,y,z,yaw,scale,tint);
  }
  room.remaining--;
  room.triangles += prototype.triangles;
  generatedTriangles += prototype.triangles;
  peakRoomTriangles = Math.max(peakRoomTriangles, room.triangles);
  return true;
}

export function drawCraftPiece(b,p,floor) {
  if (!Object.hasOwn(families,p.type) || p.type === 'candle' || p.type === 'chain') return false;
  if (p.type === 'bench' && !p.back) return false;
  const scale = p.type === 'rug' ? [p.width,1,p.depth] : p.type === 'bench' ? [p.length,1,1] : unitScale;
  const yaw = p.type === 'banner' ? Math.atan2(p.facing[0],p.facing[1]) : 0;
  return emit(b,p.type,p,p.x,floor+(p.type === 'banner' || p.type === 'tableware' ? p.y : 0),p.z,scale,yaw);
}

export function wax(b,x,z,base,wick) {
  if (!emit(b,'candle',{ x,z },x,base,z,[1,(wick-base)/0.18,1])) {
    b.use('plain').prism(x,z,0.022,base,wick,craft.profiles.wax,{sides:6});
  }
}

export function suspension(b,x,z,base,top,color) {
  const height = top-base;
  if (!emit(b,'chain',{x,z},x,base,z,[1,height,1],0,Math.max(3,Math.min(11,Math.round(height/0.084))))) {
    b.use('plain').box(x-0.012,x+0.012,z-0.012,z+0.012,base,top,color);
  }
}
