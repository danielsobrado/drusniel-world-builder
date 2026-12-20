import { Surface } from './Surface.js';
import { craft } from './settings.generated.js';
import { bed, banner, rug, sack } from './Textiles.js';
import { bucket, basket, crate, tableware, stool, bench } from './Housewares.js';
import { chest, firewood, cask } from './Joinery.js';
import { anvil, candle, chain } from './Hardware.js';

const generators = { bucket, basket, crate, tableware, stool, bench, bed, banner, rug, sack, chest, firewood, cask, anvil, candle, chain };
export const families = Object.freeze({
  bucket:'joinery', basket:'textiles', crate:'joinery', tableware:'metalwork', stool:'joinery', bench:'joinery',
  bed:'textiles', banner:'textiles', rug:'textiles', sack:'textiles',
  chest:'joinery', firewood:'joinery', cask:'joinery',
  anvil:'metalwork', candle:'metalwork', chain:'metalwork',
});

function interiorPart({ slot, color, surface }) {
  const mesh = surface.finish();
  const { positions, normals, indices } = mesh;
  // InteriorBuilder.mesh mirrors the depth of a right-handed source.
  let low = Infinity, high = -Infinity, rx = 0, rz = 0;
  for (let i=0; i<positions.length; i+=3) {
    positions[i+2] *= -1;
    normals[i+2] *= -1;
    low = Math.min(low,positions[i+1]);
    high = Math.max(high,positions[i+1]);
    rx = Math.max(rx,Math.abs(positions[i]));
    rz = Math.max(rz,Math.abs(positions[i+2]));
  }
  for (let i=0; i<indices.length; i+=3) [indices[i],indices[i+1]] = [indices[i+1],indices[i]];
  const bytes = Object.values(mesh).reduce((sum,array) => sum+array.byteLength,0);
  return { ...mesh, bytes, slot, color, minY:low, size:[2*rx,high-low,2*rz], finish:craft.finish[color] };
}

export function buildPrototype(type, options) {
  if (!Object.hasOwn(generators,type)) throw new RangeError('Unsupported craft object '+type);
  const groups = new Map();
  generators[type]((slot,color) => {
    const key = slot+'/'+color;
    if (!groups.has(key)) groups.set(key,{ slot,color,surface:new Surface() });
    return groups.get(key).surface;
  },options);
  const parts = Array.from(groups.values(),interiorPart);
  const triangles = parts.reduce((sum,p) => sum+p.indices.length/3,0);
  const bytes = parts.reduce((sum,p) => sum+p.bytes,0);
  if (!triangles || triangles > craft.limits.pieceTriangles) throw new RangeError('Craft triangle limit '+type);
  return { parts, triangles, bytes };
}

/** Per worker, immutable local meshes only. Batches receive copies through the existing mesh emitter. */
export class PrototypeCache {
  entries = new Map();
  bytes = 0;
  hits = 0;
  misses = 0;
  evictions = 0;

  constructor(limits = craft.limits) {
    this.limits = limits;
  }

  get(type, seed, near = false, fur = false, links = 0) {
    const variant = seed % this.limits.variants;
    const key = [type,variant,+near,+fur,links].join('/');
    const hit = this.entries.get(key);
    if (hit) {
      this.entries.delete(key);
      this.entries.set(key,hit);
      this.hits++;
      return hit;
    }
    this.misses++;
    const value = buildPrototype(type,{seed:variant,near,fur,links});
    if (value.bytes > this.limits.cpuBytes || !this.limits.prototypes) return value;
    while (this.entries.size >= this.limits.prototypes || this.bytes+value.bytes > this.limits.cpuBytes) {
      const oldest = this.entries.keys().next().value;
      this.bytes -= this.entries.get(oldest).bytes;
      this.entries.delete(oldest);
      this.evictions++;
    }
    this.entries.set(key,value);
    this.bytes += value.bytes;
    return value;
  }
}
