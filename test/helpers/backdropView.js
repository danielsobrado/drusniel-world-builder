import { readFileSync } from 'node:fs';
import yaml from 'js-yaml';
import { Scene } from 'three/webgpu';
import { AZGAAR_STANDARD_BIOMES, createAzgaarBiomeDefinitions } from '../../src/editor/AzgaarBiomeCatalog.js';
import { encodeMacroField } from '../../src/editor/import/MacroAtlasCodec.js';
import { BackdropHorizon } from '../../src/world-partition/BackdropHorizon.js';
import { backdropPyramid } from '../../src/world-partition/BackdropPyramid.js';
import { backdropTriangle } from '../../src/editor/world/BackdropSurface.js';
import { MacroFarTerrainView } from '../../src/editor/world/MacroFarTerrainView.js';
import { createWorldGenerator } from '../../src/editor/world/WorldGeneratorFactory.js';

const config = yaml.load(readFileSync(new URL('../../editor.config.yaml', import.meta.url), 'utf8'));
export const VISTA = { ...config.world.farTerrain.vista, enabled: true };

/** A 16 km world: sea in the west, high land up to the eastern border, where a vista continues it. */
function landWorld() {
  const biomes = createAzgaarBiomeDefinitions({ name: AZGAAR_STANDARD_BIOMES.map(b => b.name) }, []);
  return createWorldGenerator({ seed: 42, version: 1, heightScale: 12, seaLevel: -1.5 }, {
    kind: 'azgaar-macro-v2', version: 2, biomes, rivers: [],
    atlas: { width: 4, height: 1, fields: {
      elevation: encodeMacroField(Uint8Array.of(5, 40, 90, 70), 'u8'),
      biomeId: encodeMacroField(Uint8Array.of(0, 1, 4, 10), 'u8'),
    } },
    physical: { widthMeters: 16384, heightMeters: 16384 },
    bounds: { minCellX: -4096, minCellZ: -4096, widthCells: 8192, heightCells: 8192 },
    oceanTransitionCells: 4000,
    terrain: { minHeight: -16, maxHeight: 350, seaLevel: -1.5 },
  });
}

/** The far-terrain view itself over that world, with the vista on or off, built about `origin`. */
export function publishedBackdrop({ vista = true, origin = { x: 0, z: 0 } } = {}) {
  const land = landWorld();
  // The tile under a plain vertex would ask for water distances, seconds of work that no height depends on.
  const generator = vista ? land : Object.create(land, { sampleMacroColumn: {
    value: (x, z) => ({ height: land.sampleMacroHeight(x, z), tileId: 4 }) } });
  const farTerrain = { ...config.world.farTerrain, angularResolution: 64, radialResolution: 64,
    vista: { ...VISTA, enabled: vista } };
  const view = new MacroFarTerrainView({ scene: new Scene(),
    worldStore: { tileSize: 2, generator, baseTerrain: generator.source },
    floatingOrigin: { getState: () => ({ ...origin }) },
    config: { ...config, world: { ...config.world, farTerrain } } });
  const publish = () => {
    for (let i = 0; i < 500 && !view.getPreparationStatus().ready; i++) view.update();
    if (!view.getPreparationStatus().ready) throw new Error('The backdrop did not finish.');
  };
  publish();
  return { view, origin, publish };
}

/** A polar mesh with any relief. `liftAt` makes it a vista. */
export function polarBackdrop({ heightAt, liftAt = null, spokes = 128, rows = 60, inner = 256, outer = 6000 }) {
  const radii = Float32Array.from({ length: rows }, (_, i) => inner + (outer - inner) * (i / (rows - 1)) ** 1.5);
  const positions = new Float32Array(rows * spokes * 3), lifts = new Float32Array(rows * spokes);
  for (let r = 0; r < rows; r++) for (let s = 0; s < spokes; s++) {
    const i = r * spokes + s, angle = 2 * Math.PI * s / spokes;
    const x = Math.cos(angle) * radii[r], z = Math.sin(angle) * radii[r];
    lifts[i] = liftAt?.(x, z) ?? 0;
    positions.set([x, heightAt(x, z) + lifts[i], z], i * 3);
  }
  const attributes = { position: { version: 1 }, ...(liftAt && { vistaLift: { array: lifts } }) };
  return { radii, positions, angularResolution: spokes, builtOriginX: 0, builtOriginZ: 0,
    ...(liftAt && { vista: { split: rows - 1 }, vistaConfig: VISTA }), mesh: { visible: true },
    geometry: { attributes, getAttribute: name => attributes[name] } };
}

/** Height of the mesh the GPU draws at a point, for one camera (VistaMaterial); null off its regular rows. */
export function drawnHeight(view, x, z, camera, fade = VISTA) {
  const triangle = backdropTriangle(view, x, z);
  if (!triangle) return null;
  const lifts = view.vista ? view.geometry.getAttribute('vistaLift').array : null;
  const { i, j, k, u0, u1, u2 } = triangle;
  const vertex = v => {
    const y = view.positions[v * 3 + 1];
    if (!lifts) return y;
    const distance = Math.hypot(view.positions[v * 3] + view.builtOriginX - camera.x,
      view.positions[v * 3 + 2] + view.builtOriginZ - camera.z);
    const t = Math.min(1, Math.max(0, (distance - fade.fadeStartMeters) / (fade.fadeEndMeters - fade.fadeStartMeters)));
    return y + lifts[v] * (t * t * (3 - 2 * t) - 1);
  };
  return u0 * vertex(i) + u1 * vertex(j) + u2 * vertex(k);
}

/** Stands in for the browser's Worker until the test ends; `answer` runs the posted job as the worker does. */
export function fakeHorizonWorker(t) {
  const state = { started: 0, stopped: 0, jobs: [] };
  const previous = globalThis.Worker;
  globalThis.Worker = class {
    constructor() { state.started++; state.worker = this; }
    postMessage(data, transfer) { state.jobs.push(structuredClone(data, { transfer })); }
    terminate() { state.stopped++; }
  };
  t.after(() => { if (previous) globalThis.Worker = previous; else delete globalThis.Worker; });
  state.answer = () => state.worker.onmessage({ data: {
    pyramid: structuredClone(backdropPyramid(state.jobs.at(-1))), ms: 1 } });
  return state;
}

/** The map the worker makes of a view, and the job it was made from. */
export function horizonMap(t, view, center, options = {}) {
  const worker = fakeHorizonWorker(t);
  const culler = { enabled: true, getRevision: () => 0, radiusMeters: 3584, spacingMeters: 32,
    reliefMarginMeters: 4, publish(pyramid, at, revision, eyeClears) { Object.assign(this, { pyramid, eyeClears }); }, ...options };
  if (!new BackdropHorizon().request(view, culler, center, 0)) throw new Error('No map was requested.');
  worker.answer();
  return { pyramid: culler.pyramid, eyeClears: culler.eyeClears, job: worker.jobs.at(-1) };
}
