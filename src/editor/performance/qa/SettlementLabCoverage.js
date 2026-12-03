import { SETTLEMENT_LAB_CONDITIONS, SETTLEMENT_LAB_DIAGNOSTIC_MODES, SETTLEMENT_LAB_SCENE_IDS } from './SettlementVisualLabPoses.js';

function sameSet(values, expected) {
  return Array.isArray(values) && values.length === expected.length
    && new Set(values).size === expected.length && expected.every((value) => values.includes(value));
}

export function releaseCoverageFailures(report) {
  const failures = [];
  const scenes = SETTLEMENT_LAB_SCENE_IDS;
  const conditions = Object.keys(SETTLEMENT_LAB_CONDITIONS);
  const modes = SETTLEMENT_LAB_DIAGNOSTIC_MODES.filter((mode) => mode !== 'D00');
  if (!sameSet(report.scenes, scenes) || !sameSet(report.conditions, conditions)
      || !sameSet(report.diagnosticModes, modes) || !scenes.includes(report.diagnosticScene)) {
    failures.push('incomplete release scene, condition or diagnostic selection');
  }
  if (report.viewport?.width !== 2560 || report.viewport?.height !== 1440) failures.push('release requires 2560x1440');
  if (report.adapter?.backend !== 'webgpu' || report.adapter?.fallback !== false
      || /swiftshader|lavapipe|llvmpipe|warp|basic render/i.test(JSON.stringify(report.adapter))) failures.push('hardware WebGPU evidence missing');
  if (report.errors?.count !== 0) failures.push('browser error evidence missing or failed');
  const expected = new Set(scenes.flatMap((scene) => conditions.map((condition) => `${scene}-${condition}-D00`)));
  for (const mode of modes) expected.add(`${report.diagnosticScene}-${report.conditions?.[0]}-${mode}`);
  const names = new Set();
  for (const shot of report.shots ?? []) {
    if (names.has(shot.name) || !expected.has(shot.name) || shot.name !== `${shot.scene}-${shot.condition}-${shot.mode}`) failures.push(`unexpected or duplicate shot: ${shot.name}`);
    names.add(shot.name);
    if (!/^[a-f0-9]{64}$/.test(shot.imageSha256 ?? '')) failures.push(`missing screenshot hash: ${shot.name}`);
  }
  if (names.size !== expected.size || report.expectedShotCount !== expected.size
      || [...expected].some((name) => !names.has(name))) failures.push('incomplete release capture matrix');
  return failures;
}
