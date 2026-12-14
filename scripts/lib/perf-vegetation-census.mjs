// Node side of `qa:perf --vegetation-census` and `--pose`; the page side is
// src/editor/performance/qa/VegetationOverdrawCensus.js.

export const PER_FAMILY_GPU_TIME = Object.freeze({
  supported: false,
  reason: 'three r187 writes WebGPU timestamps only at render-pass boundaries (WebGPUBackend '
    + 'timestampWrites per pass descriptor); the vegetation families draw inside the one main pass, '
    + 'so timing them would mean splitting that pass, which changes render order and load/store ops.',
});

/** A worst-case pose from scripts/fixtures/environment-look-shots.json, in the harness's degrees. */
export function resolvePerfPose(fixture, id) {
  const pose = fixture.poses.find(entry => entry.id === id);
  if (!pose) throw new Error(`Unknown --pose ${id}; see scripts/fixtures/environment-look-shots.json.`);
  if (pose.world !== 'procedural') throw new Error(`--pose ${id} is in the ${pose.world} world; qa:perf runs the procedural world.`);
  const degrees = radians => String(Math.round(radians * 180 / Math.PI * 1000) / 1000);
  return { x: String(pose.x), z: String(pose.z), yaw: degrees(pose.yaw ?? 0), pitch: degrees(pose.pitch ?? 0) };
}

const round = value => Math.round(value * 1000) / 1000;

/** Per-frame averages per family/tier, and alpha-tested coverage as viewport layers. */
export function summarizeVegetationCensus(raw) {
  const pixels = raw.viewport.width * raw.viewport.height;
  const keys = new Set([...Object.values(raw.passes).flatMap(Object.keys), ...Object.keys(raw.area)]);
  const perPass = (pass, key) => {
    const row = raw.passes[pass]?.[key];
    return { draws: round((row?.draws ?? 0) / raw.frames), instances: Math.round((row?.instances ?? 0) / raw.frames) };
  };
  const families = {};
  const totals = { mainDraws: 0, shadowDraws: 0, alphaTestedScreenLayers: 0 };
  for (const key of [...keys].sort()) {
    const main = raw.passes.main?.[key];
    const area = raw.area[key];
    const row = families[key] = {
      main: perPass('main', key), shadow: perPass('shadow', key), other: perPass('other', key),
      alphaTested: (main?.alphaTestedDraws ?? 0) > 0,
      gpuCulledCandidates: (main?.gpuCulledDraws ?? 0) > 0 || Boolean(area?.gpuCulledCandidates),
      alphaTestedScreenLayers: area ? round(area.alphaTestedPx / pixels) : 0,
      projectedInstances: area?.projectedInstances ?? 0,
      unknownLayoutDraws: area?.unknownLayoutDraws ?? 0,
    };
    totals.mainDraws += row.main.draws;
    totals.shadowDraws += row.shadow.draws;
    totals.alphaTestedScreenLayers += row.alphaTestedScreenLayers;
  }
  for (const name of Object.keys(totals)) totals[name] = round(totals[name]);
  return {
    frames: raw.frames, viewport: raw.viewport, camera: raw.camera, families, totals,
    areaMethod: 'Last census frame, main camera: each in-frustum alpha-tested instance\'s bounding sphere '
      + 'projected as a disc and clipped to the viewport, summed and divided by viewport pixels. An upper '
      + 'bound on alpha-tested fragment layers (cutouts, depth rejection and card orientation are ignored).',
    gpuPerFamily: PER_FAMILY_GPU_TIME,
    ...(raw.terrainBatching ? { terrainBatching: raw.terrainBatching } : {}),
  };
}
