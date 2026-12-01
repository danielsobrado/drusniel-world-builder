import { Color, DataTexture, FloatType, RGBAFormat, StorageBufferAttribute, Vector2, Vector4 } from 'three/webgpu';
import {
  Fn, If, Loop, array, dot, float, ivec2, min, mix, normalWorld, positionWorld,
  select, sqrt, storage, textureLoad, uniform, uniformArray, vec3, vec4,
} from 'three/tsl';
import { GRAPH_OPS, GRAPH_TARGETS, LOOK_CHANNELS, MAX_LOOKS, MAX_NODES, MAX_VERTICES, compileEnvironmentGraph } from './EnvironmentLooks.js';

const ATLAS_CHUNKS = 16;
const TABLE_WIDTH = 256;
const emptyAtlas = new DataTexture(new Float32Array(4), 1, 1, RGBAFormat, FloatType);
const atlas = textureLoad(emptyAtlas);
let configured = false;
let storageNode = null;
let storageImage = null;
let tableLength = 0;
const uniformGroups = new Map();
const read = (x, y) => storageNode ? storageNode.element(y.mul(storageImage.width).add(x)) : atlas.load(ivec2(x, y));
function table(length, groupKey) {
  const start = tableLength;
  tableLength += length;
  let group;
  let uniformOffset;
  if (groupKey) {
    group = uniformGroups.get(groupKey) ?? { length: 0, node: null };
    uniformGroups.set(groupKey, group);
    uniformOffset = group.length;
    group.length += length;
  }
  return {
    element(index) {
      if (group?.node) return group.node.element(index.add(uniformOffset).toInt());
      const offset = index.add(start).toInt();
      return read(offset.mod(TABLE_WIDTH), offset.div(TABLE_WIDTH).toInt());
    },
    set(index, x, y, z, w) {
      if (group?.node) {
        group.node.array[uniformOffset + index].set(x, y, z, w);
        return;
      }
      const address = start + index;
      const { data, width } = storageImage ?? atlas.value.image;
      const offset = (Math.floor(address / TABLE_WIDTH) * width + address % TABLE_WIDTH) * 4;
      data[offset] = x;
      data[offset + 1] = y;
      data[offset + 2] = z;
      data[offset + 3] = w;
    },
  };
}
const count = uniform(0, 'int');
const biomeCount = uniform(0, 'int');
const atlasTags = table(ATLAS_CHUNKS ** 2);
const atlasOrigin = uniform(new Vector2());
const cellSize = uniform(1);
const chunkCells = uniform(1, 'int');
const regions = table(MAX_LOOKS, 'regions'); // biome id (-1 for an area), vertex count, feather, unused
const bounds = table(MAX_LOOKS, 'regions');
const edges = table(MAX_LOOKS * MAX_VERTICES, 'regions');
const palettes = table(MAX_LOOKS * LOOK_CHANNELS.length, 'regions');
const programs = Object.fromEntries(GRAPH_TARGETS.map(target => [target, {
  headers: table(MAX_LOOKS, target),
  code: table(MAX_LOOKS * MAX_NODES, target),
  constants: table(MAX_LOOKS * MAX_NODES, `${target}-constants`),
}]));
const TABLE_ROWS = Math.ceil(tableLength / TABLE_WIDTH);

export function configureEnvironmentLookBackend(terrainView, webgpu) {
  configured = true;
  storageNode = storageImage = null;
  // Terrain already uses WebGL's texture units. Pack each fallback block
  // below its portable 16 KiB minimum and reserve the texture for tile lookup.
  for (const group of uniformGroups.values()) {
    group.node = webgpu ? null : uniformArray(Array.from({ length: group.length }, () => new Vector4()), 'vec4');
  }
  if (!webgpu) return;
  const size = terrainView.chunkSize;
  const width = Math.max(TABLE_WIDTH, Math.ceil(size * ATLAS_CHUNKS / 4));
  const data = new Float32Array(width * (TABLE_ROWS + size * ATLAS_CHUNKS) * 4);
  const attribute = new StorageBufferAttribute(data, 4);
  storageNode = storage(attribute, 'vec4', attribute.count).toReadOnly();
  storageImage = { data, width, attribute };
}

const wrapped = index => index.mod(ATLAS_CHUNKS).add(ATLAS_CHUNKS).mod(ATLAS_CHUNKS);

const streamedBiome = Fn(() => {
  const coords = positionWorld.xz.sub(atlasOrigin).mul(new Vector2(1, -1))
    .div(cellSize).floor().toIVec2().toVar();
  const chunk = coords.toVec2().div(chunkCells.toFloat()).floor().toIVec2().toVar();
  const ax = wrapped(chunk.x).toVar();
  const az = wrapped(chunk.y).toVar();
  const tag = atlasTags.element(az.mul(ATLAS_CHUNKS).add(ax));
  const biome = float(-1).toVar();
  If(tag.z.greaterThan(0).and(tag.x.equal(chunk.x.toFloat())).and(tag.y.equal(chunk.y.toFloat())), () => {
    const local = coords.sub(chunk.mul(chunkCells));
    const pixel = ivec2(ax, az).mul(chunkCells).add(local);
    const packed = read(pixel.x.div(4).toInt(), pixel.y.add(TABLE_ROWS));
    biome.assign(packed.element(pixel.x.mod(4)));
  });
  return biome;
});

const areaWeight = Fn(([index, region]) => {
  const point = positionWorld.xz;
  const box = bounds.element(index);
  const weight = float(0).toVar();
  If(point.x.greaterThanEqual(box.x).and(point.y.greaterThanEqual(box.y))
    .and(point.x.lessThanEqual(box.z)).and(point.y.lessThanEqual(box.w)), () => {
    const inside = float(0).toVar();
    const nearest = float(1e20).toVar();
    Loop({ end: region.y.toInt(), name: 'edgeIndex' }, ({ edgeIndex }) => {
      const edge = edges.element(index.mul(MAX_VERTICES).add(edgeIndex)).toVar();
      const a = edge.xy;
      const b = edge.zw;
      const ab = b.sub(a);
      const ap = point.sub(a);
      If(a.y.greaterThan(point.y).notEqual(b.y.greaterThan(point.y)), () => {
        If(point.x.lessThan(a.x.add(ab.x.mul(ap.y).div(ab.y))), () => inside.assign(inside.oneMinus()));
      });
      If(region.z.greaterThan(0), () => {
        const d = ap.sub(ab.mul(dot(ap, ab).div(dot(ab, ab).max(1e-8)).clamp(0, 1)));
        nearest.assign(min(nearest, dot(d, d)));
      });
    });
    If(inside.greaterThan(0), () => {
      weight.assign(select(region.z.greaterThan(0), sqrt(nearest).div(region.z.max(1e-6)).smoothstep(0, 1), 1));
    });
  });
  return weight;
});

function lookWeight(index, region, biome) {
  const weight = float(0).toVar();
  If(region.x.lessThan(0), () => weight.assign(areaWeight(index, region)))
    .Else(() => weight.assign(select(region.x.equal(biome), 1, 0)));
  return weight;
}

function paletteColor(channel, color, swatch) {
  if (channel === 'water') return color.mul(swatch);
  const brightness = dot(color, vec3(0.2126, 0.7152, 0.0722)).mul(1.5).add(0.4);
  return mix(color, swatch.mul(brightness), 0.7);
}

function environmentPalette(channel, baseColor) {
  const column = LOOK_CHANNELS.indexOf(channel);
  const colors = Fn(() => {
    const tinted = vec3(0).toVar();
    const weight = float(0).toVar();
    If(count.greaterThan(0), () => {
      const biome = float(-1).toVar();
      If(biomeCount.greaterThan(0), () => biome.assign(streamedBiome()));
      Loop({ end: count, name: 'lookIndex' }, ({ lookIndex }) => {
        const swatch = palettes.element(lookIndex.mul(LOOK_CHANNELS.length).add(column)).toVar();
        If(swatch.w.greaterThan(0), () => {
          const blend = lookWeight(lookIndex, regions.element(lookIndex), biome);
          tinted.assign(mix(tinted, swatch.rgb, blend));
          weight.assign(mix(weight, 1, blend));
        });
      });
    });
    return vec4(tinted, weight);
  })().toVar();
  return mix(baseColor, paletteColor(channel, baseColor, colors.rgb.div(colors.a.max(1e-6))), colors.a);
}

function runGraph(program, index, header, values) {
  const result = array('vec3', MAX_NODES).toVar();
  Loop({ end: header.x.toInt(), name: 'instructionIndex' }, ({ instructionIndex }) => {
    const instruction = index.mul(MAX_NODES).add(instructionIndex);
    const op = program.code.element(instruction).toVar();
    const value = vec3(0).toVar();
    const a = () => result.element(op.y.toInt());
    const b = () => result.element(op.z.toInt());
    const c = () => result.element(op.w.toInt());
    const assign = (kind, get) => If(op.x.equal(GRAPH_OPS[kind]), () => value.assign(get()));
    assign('number', () => program.constants.element(instruction).rgb);
    assign('color', () => program.constants.element(instruction).rgb);
    for (const [kind, get] of Object.entries(values)) assign(kind, get);
    assign('add', () => a().add(b()));
    assign('multiply', () => a().mul(b()));
    assign('ramp', () => {
      const span = c().x.sub(b().x);
      const divisor = select(span.lessThan(0), span.min(-1e-6), span.max(1e-6));
      return vec3(a().x.sub(b().x).div(divisor).smoothstep(0, 1));
    });
    assign('mixNumber', () => mix(a(), b(), c().x.clamp(0, 1)));
    assign('mixColor', () => mix(a(), b(), c().x.clamp(0, 1)));
    result.element(instructionIndex).assign(value.clamp(-1e6, 1e6));
  });
  return result;
}

/** Apply a world look to an existing surface. Returns the original values when unstyled. */
export function environmentSurface(channel, baseColor, baseRoughness = float(0.8), {
  target = null, tile = null, snow = float(0), moss = float(0), wetness = float(0),
} = {}) {
  if (!configured) return { color: baseColor, roughness: baseRoughness };
  const program = programs[target];
  if (!program) return { color: environmentPalette(channel, baseColor), roughness: baseRoughness };
  const column = LOOK_CHANNELS.indexOf(channel);
  const rendered = Fn(() => {
    const stockColor = vec3(0).toVar();
    stockColor.assign(baseColor);
    const color = vec3(0).toVar();
    color.assign(stockColor);
    const roughness = float(0).toVar();
    roughness.assign(baseRoughness);
    If(count.greaterThan(0), () => {
      const biome = tile ?? float(-1).toVar();
      if (!tile) If(biomeCount.greaterThan(0), () => biome.assign(streamedBiome()));
      const palette = vec3(0).toVar();
      palette.assign(stockColor);
      Loop({ end: count, name: 'lookIndex' }, ({ lookIndex: i }) => {
        const region = regions.element(i).toVar();
        const swatch = palettes.element(i.mul(LOOK_CHANNELS.length).add(column)).toVar();
        const header = program.headers.element(i).toVar();
        If(swatch.w.greaterThan(0).or(header.x.greaterThan(0)), () => {
          const weight = lookWeight(i, region, biome);
          If(weight.greaterThan(0), () => {
            const albedo = vec3(0).toVar();
            albedo.assign(color);
            const graphPalette = vec3(0).toVar();
            graphPalette.assign(palette);
            If(swatch.w.greaterThan(0), () => {
              albedo.assign(paletteColor(channel, stockColor, swatch.rgb));
              graphPalette.assign(swatch.rgb);
              palette.assign(mix(palette, swatch.rgb, weight));
            });
            If(header.x.greaterThan(0), () => {
              const registers = runGraph(program, i, header, {
                height: () => vec3(positionWorld.y),
                slope: () => vec3(normalWorld.y.abs().oneMinus()),
                snow: () => vec3(snow),
                moss: () => vec3(moss),
                wetness: () => vec3(wetness),
                baseColor: () => albedo,
                baseRoughness: () => vec3(roughness),
                palette: () => graphPalette,
              });
              If(header.y.greaterThanEqual(0), () => albedo.assign(registers.element(header.y.toInt()).clamp(0, 4)));
              If(header.z.greaterThanEqual(0), () => roughness.assign(mix(roughness, registers.element(header.z.toInt()).x.clamp(0.04, 1), weight)));
            });
            color.assign(mix(color, albedo, weight));
          });
        });
      });
    });
    return vec4(color, roughness);
  })().toVar();
  return { color: rendered.rgb, roughness: rendered.a };
}

export class EnvironmentLookRenderer {
  constructor(terrainView) {
    this.terrain = terrainView;
    this.layers = [];
    this.pages = [];
    this.storage = storageImage;
    count.value = 0;
    biomeCount.value = 0;
  }

  setDocument(document) {
    this.layers = [
      ...Object.entries(document.biomes).map(([id, look]) => ({ ...look, biome: Number(id) })),
      ...document.areas.map(look => ({ ...look, biome: -1 })),
    ].filter(look => Object.keys(look.palette ?? {}).length
      || Object.values(look.graphs ?? {}).some(graph => graph.outputs.color || graph.outputs.roughness));
    count.value = this.layers.length;
    biomeCount.value = this.layers.filter(look => look.biome >= 0).length;
    if (!count.value) return;
    this.prepareTexture();
    const color = new Color();
    this.layers.forEach((look, index) => {
      regions.set(index, look.biome, look.points?.length ?? 0, look.feather ?? 0, 0);
      LOOK_CHANNELS.forEach((key, column) => {
        const swatch = index * LOOK_CHANNELS.length + column;
        if (!look.palette?.[key]) palettes.set(swatch, 0, 0, 0, 0);
        else {
          color.set(look.palette[key]);
          palettes.set(swatch, color.r, color.g, color.b, 1);
        }
      });
      for (const [target, program] of Object.entries(programs)) {
        const compiled = look.graphs?.[target] && compileEnvironmentGraph(look.graphs[target], target);
        program.headers.set(index, compiled?.instructions.length ?? 0, ...(compiled?.outputs ?? [-1, -1]), 0);
        compiled?.instructions.forEach(({ op, args, value }, step) => {
          const offset = index * MAX_NODES + step;
          program.code.set(offset, op, args[0] ?? 0, args[1] ?? 0, args[2] ?? 0);
          if (typeof value === 'string') {
            color.set(value);
            program.constants.set(offset, color.r, color.g, color.b, 0);
          } else {
            const scalar = value ?? 0;
            program.constants.set(offset, scalar, scalar, scalar, 0);
          }
        });
      }
    });
    this.boundsDirty = true;
    this.update();
  }

  prepareTexture() {
    const size = this.terrain.chunkSize;
    cellSize.value = this.terrain.worldStore.tileSize;
    chunkCells.value = size;
    if (this.storage) return;
    const neededRows = TABLE_ROWS + (biomeCount.value ? size * ATLAS_CHUNKS : 0);
    if (this.texture?.image.height >= neededRows) return;
    const previous = this.texture;
    const width = Math.max(TABLE_WIDTH, Math.ceil(size * ATLAS_CHUNKS / 4));
    this.texture = new DataTexture(new Float32Array(width * neededRows * 4), width, neededRows, RGBAFormat, FloatType);
    atlas.value = this.texture;
    previous?.dispose();
    this.pages.length = 0;
    this.originX = NaN;
  }

  update() {
    if (!count.value) return;
    const { originX, originZ } = this.terrain.floatingOrigin;
    const size = this.terrain.chunkSize;
    if (originX !== this.originX || originZ !== this.originZ) {
      this.originX = originX;
      this.originZ = originZ;
      const span = size * this.terrain.worldStore.tileSize;
      this.anchorX = Math.floor(originX / span / ATLAS_CHUNKS) * ATLAS_CHUNKS;
      this.anchorZ = Math.floor(-originZ / span / ATLAS_CHUNKS) * ATLAS_CHUNKS;
      atlasOrigin.value.set(this.anchorX * span - originX, -this.anchorZ * span - originZ);
      for (let tag = 0; tag < ATLAS_CHUNKS ** 2; tag += 1) atlasTags.set(tag, 0, 0, 0, 0);
      this.pages.length = 0;
      this.boundsDirty = true;
    }
    const { data: pixels, width } = this.storage ?? this.texture.image;
    let start = pixels.length;
    let end = 0;
    let tagsDirty = false;
    const dirty = (from, to) => { start = Math.min(start, from); end = Math.max(end, to); };
    if (this.boundsDirty) {
      dirty(0, TABLE_ROWS * width * 4);
      this.boundsDirty = false;
      this.layers.forEach((look, index) => {
        if (!look.points) return;
        const points = look.points.map(({ x, z }) => [x - originX, z - originZ]);
        const xs = points.map(([x]) => x);
        const zs = points.map(([, z]) => z);
        bounds.set(index, Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs));
        points.forEach(([x, z], vertex) => {
          edges.set(index * MAX_VERTICES + vertex, x, z, ...points[(vertex + 1) % points.length]);
        });
      });
    }
    if (biomeCount.value) {
      for (const slot of this.terrain.slots) {
        const { descriptor, page } = slot;
        if (!descriptor || !page || page.chunkX !== descriptor.chunkX || page.chunkZ !== descriptor.chunkZ) continue;
        const { chunkX, chunkZ } = descriptor;
        const x = modulo(chunkX);
        const z = modulo(chunkZ);
        const key = z * ATLAS_CHUNKS + x;
        if (this.pages[key] === page.tiles) continue;
        this.pages[key] = page.tiles;
        atlasTags.set(key, chunkX - this.anchorX, chunkZ - this.anchorZ, 1, 0);
        tagsDirty = true;
        dirty((TABLE_ROWS + z * size) * width * 4, (TABLE_ROWS + (z + 1) * size) * width * 4);
        for (let row = 0; row < size; row += 1) {
          const offset = (TABLE_ROWS + z * size + row) * width * 4 + x * size;
          pixels.set(page.tiles.subarray(row * size, (row + 1) * size), offset);
        }
      }
    }
    if (end <= start && !tagsDirty) return;
    if (this.storage) {
      const { attribute } = this.storage;
      if (tagsDirty && start > 0) attribute.addUpdateRange(0, TABLE_WIDTH * 4);
      if (end > start) attribute.addUpdateRange(start, end - start);
      attribute.needsUpdate = true;
    } else this.texture.needsUpdate = true;
  }

  dispose() {
    configured = false;
    count.value = 0;
    biomeCount.value = 0;
    if (this.texture) {
      atlas.value = emptyAtlas;
      this.texture.dispose();
    }
    if (this.storage) {
      const backend = this.terrain.renderer.backend;
      if (backend.has(this.storage.attribute)) backend.destroyAttribute(this.storage.attribute);
      storageNode = storageImage = null;
    }
  }
}

function modulo(chunk) {
  return (chunk % ATLAS_CHUNKS + ATLAS_CHUNKS) % ATLAS_CHUNKS;
}
