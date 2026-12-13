import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const tests = [
  'test/async-compute-pipelines.test.js',
  'test/impostor-workgroup-compaction.test.js',
  'test/tree-impostor-empty-batch.test.js',
  'test/tree-impostor-preparation.test.js',
  'test/wind-refresh-policy.test.js',
  'test/world-wind-field.test.js',
  'test/snowfall-field.test.js',
  'test/snow-deform-dispatch.test.js',
  'test/snow-deform-texture-binding.test.js',
  'tests/snowIceUpgrade.test.js',
  'test/snow-stencil-plan.test.js',
  'test/snow-brush-bins.test.js',
  'test/snow-sparse-plan.test.js',
  'test/snow-wake-velocity.test.js',
  'test/snow-compute-field-budget.test.js',
  'test/compute-preparation.test.js',
  'test/local-ground-texture-retention.test.js',
  'test/snow-particle-population.test.js',
  'test/ground-contact-sampling.test.js',
  'test/ground-deformation.test.js',
  'test/biome-surface-response.test.js',
  'test/ground-patch-cache.test.js',
  'test/local-ground-patch-sharing.test.js',
  'test/revisioned-ground-analysis.test.js',
  'test/wetness-redraw-policy.test.js',
  'test/wetness-field.test.js',
  'test/cloud-noise-cache-policy.test.js',
  'test/compute-timestamp-capture.test.js',
  'test/gpu-compute-profiler.test.js',
  'test/gpu-pass-feedback.test.js',
  'test/compute-workload-attribution.test.js',
  'test/environment-deadline-hygiene.test.js',
  'test/environmental-pass-scheduler.test.js',
  'test/gpu-compute-budget.test.js',
  'test/environmental-gpu-advice.test.js',
  'test/analytic-particle-mesh.test.js',
  'test/analytic-particle-mesh-three.test.js',
  'test/particle-work-telemetry.test.js',
  'test/disc-billboard-geometry.test.js',
  'test/particle-lighting-blend.test.js',
  'test/fire-effects-shaders.test.js',
  'test/particle-noise-work.test.js',
  'test/vfx-simulation.test.js',
  'test/ambient-screen-lod.test.js',
  'test/ambient-screen-lod-three.test.js',
  'test/terrain-material-water-halo-copy.test.js',
  'test/terrain-material-bake-runtime-halo.test.js',
  'test/terrain-material-bake-water-halo.test.js',
  'test/terrain-material-bake-cpu.test.js',
  'test/terrain-bake-neighbor-resolver.test.js',
  'test/terrain-material-bake-source-pad.test.js',
  'test/terrain-bake-shape-reuse.test.js',
  'test/terrain-bake-water-distance.test.js',
  'test/terrain-bake-lab-cache.test.js',
  'test/resident-animation-clock.test.js',
  'test/drainage-workspace.test.js',
  'test/mountain-hydrology.test.js',
  'test/mountain-morphology-system.test.js',
  'test/synchronous-compute-submission.test.js',
  'test/environmental-qa-flags.test.js',
];

if (process.argv.includes('--list')) {
  console.log(tests.join('\n'));
} else {
  const result = spawnSync(process.execPath, ['--test', ...tests], { cwd: root, stdio: 'inherit' });
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
}
