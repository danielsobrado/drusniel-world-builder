import { BufferAttribute, DataTexture, DoubleSide, LinearFilter, LinearMipmapLinearFilter,
  MeshLambertNodeMaterial, RepeatWrapping, RGFormat } from 'three/webgpu';
import { mix, normalWorld, smoothstep, texture, uv, vec3, vertexColor } from 'three/tsl';
import { buildingShadeEmission } from '../forest/foliageLight.js';
import { stormRainUniform, stormSnowCoverUniform } from '../../weather/storm/stormGroundUniforms.js';

const TILE = 64;
const BAY_WIDTH = 2.6;
const FLOOR_HEIGHT = 3.1;
const SLICE = 1024;
let atlas = null, owners = 0;

// The channels repeat independently without mip bleed across wall and roof tiles.
function architectureAtlas() {
  const pixels = new Uint8Array(TILE * TILE * 2);
  for (let i = 0; i < TILE * TILE; i++) {
    const u = (i % TILE + 0.5) / TILE, v = (Math.floor(i / TILE) + 0.5) / TILE;
    const window = u > 0.32 && u < 0.68 && v > 0.38 && v < 0.78;
    pixels[i * 2] = window ? 116 : v < 0.07 ? 219 : 255;
    pixels[i * 2 + 1] = (v * 8) % 1 > 0.8 ? 216 : 255;
  }
  const map = new DataTexture(pixels, TILE, TILE, RGFormat);
  map.wrapS = map.wrapT = RepeatWrapping;
  map.generateMipmaps = true;
  map.minFilter = LinearMipmapLinearFilter;
  map.magFilter = LinearFilter;
  map.needsUpdate = true;
  return map;
}

export function proxyMaterial(architecture = false) {
  const material = new MeshLambertNodeMaterial({ fog: true });
  const up = smoothstep(0.25, 0.7, normalWorld.y);
  let base = vertexColor().rgb;
  if (architecture) {
    atlas ??= architectureAtlas();
    owners++;
    const detail = texture(atlas, uv());
    base = base.mul(mix(detail.r, detail.g, up));
    material.side = DoubleSide;
    const release = () => {
      material.removeEventListener('dispose', release);
      if (--owners === 0) { atlas.dispose(); atlas = null; }
    };
    material.addEventListener('dispose', release);
  }
  material.colorNode = mix(base.mul(stormRainUniform.mul(-0.15).add(1)),
    vec3(0.84, 0.88, 0.92), up.mul(stormSnowCoverUniform));
  // The buildings it stands for get sky and ground light in their shade (townGrade): without it their
  // stand-ins go dark there, and a town changes tone as one walks up to it.
  if (architecture) material.emissiveNode = buildingShadeEmission(material.colorNode, { fill: 1.1, bounce: 1.3, ambient: false });
  material.name = architecture ? 'hlod-baked-architecture' : 'hlod-baked-landscape';
  return material;
}

// Approximate local occlusion from the steepest inward edge. Source arrays may belong to the DDC.
export function* bakeProxyVertices(geometry, architecture = false) {
  const { position, normal, color } = geometry.attributes;
  const count = position.count, indices = geometry.index.array;
  const cavity = new Float32Array(count);
  const rgb = new Float32Array(count * 3);
  const coords = architecture ? new Float32Array(count * 2) : null;
  const edge = (a, b) => {
    const x = position.getX(b) - position.getX(a);
    const y = position.getY(b) - position.getY(a);
    const z = position.getZ(b) - position.getZ(a);
    const dot = x * normal.getX(a) + y * normal.getY(a) + z * normal.getZ(a);
    if (dot > 0) cavity[a] = Math.max(cavity[a], dot / Math.sqrt(x*x + y*y + z*z));
  };
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i], b = indices[i+1], c = indices[i+2];
    edge(a,b); edge(b,c); edge(c,a);
    edge(b,a); edge(c,b); edge(a,c);
    if (i % (SLICE * 3) === 0) yield;
  }
  for (let i = 0; i < count; i++) {
    const x = position.getX(i), y = position.getY(i), z = position.getZ(i);
    const nx = normal.getX(i), ny = normal.getY(i), nz = normal.getZ(i);
    const variation = Math.sin(x * 0.37 + z * 0.29 + y * 0.17) * 0.055;
    const shade = (0.92 + 0.08 * ny + variation) * (1 - 0.25 * Math.min(1, cavity[i]));
    for (let k = 0; k < 3; k++) rgb[i*3+k] = (color?.array[i*3+k] ?? 1) * shade;
    if (coords) {
      coords[i*2] = (x*nz - z*nx) / (BAY_WIDTH * Math.max(0.001, Math.hypot(nx,nz)));
      coords[i*2+1] = (ny > 0.7 ? x + z : y) / FLOOR_HEIGHT;
    }
    if (i % SLICE === 0) yield;
  }
  geometry.setAttribute('color', new BufferAttribute(rgb, 3));
  if (coords) geometry.setAttribute('uv', new BufferAttribute(coords, 2));
}
