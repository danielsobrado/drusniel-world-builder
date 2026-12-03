import { releaseCoverageFailures } from './SettlementLabCoverage.js';

/**
 * Pure strict-comparison contract validator and independent acceptance gate
 * evaluator for the Golden Street Visual Quality Laboratory.
 *
 * Shared by `scripts/run-settlement-visual-lab.mjs` and unit tests so every
 * acceptance loophole (missing metadata, pitch/FOV/YAML drift, blocked
 * traversal, performance budget violations) is verified deterministically.
 */

export const DEFAULT_PERFORMANCE_BUDGETS = Object.freeze({
  minFps: 60,
  maxP95Ms: 16.7,
  maxP99Ms: 25.0,
  maxStartupMs: 20000,
  minTraversalMeters: 12,
  maxGpuFrameMs: 12,
  maxGpuMemoryBytes: 12 * 1024 ** 3,
});

function close(a, b, tol) {
  return Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) <= tol;
}

/**
 * Validates that a candidate capture strictly matches a baseline capture across
 * world seed, YAML config hash, full camera transform (x/y/z/yaw/pitch/fov/mode),
 * complete quality profile (including renderPath), viewport, and effective lighting.
 * Missing metadata is rejected rather than silently skipped.
 */
export function validateStrictComparison(entry, baseShot, { baselineReport, burgId, viewport }) {
  const mismatches = [];
  if (!baselineReport || !baseShot) {
    return ['missing baseline report or shot'];
  }
  if (baselineReport.burgId !== burgId) mismatches.push(`burgId ${burgId} !== ${baselineReport.burgId}`);
  if (baselineReport.viewport?.width !== viewport.width || baselineReport.viewport?.height !== viewport.height) {
    mismatches.push(`viewport ${viewport.width}x${viewport.height} !== ${baselineReport.viewport?.width}x${baselineReport.viewport?.height}`);
  }

  const curTel = entry?.telemetry;
  const baseTel = baseShot?.telemetry;
  if (!curTel || !baseTel) {
    mismatches.push('missing telemetry block');
    return mismatches;
  }

  if (!Number.isFinite(curTel.worldSeed) || !Number.isFinite(baseTel.worldSeed)) {
    mismatches.push('missing worldSeed metadata');
  } else if (curTel.worldSeed !== baseTel.worldSeed) {
    mismatches.push(`worldSeed ${curTel.worldSeed} !== ${baseTel.worldSeed}`);
  }

  if (typeof curTel.configHash !== 'string' || typeof baseTel.configHash !== 'string') {
    mismatches.push('missing YAML configHash metadata');
  } else if (curTel.configHash !== baseTel.configHash) {
    mismatches.push(`configHash ${curTel.configHash} !== ${baseTel.configHash}`);
  }

  if (typeof curTel.architectureGrammarHash !== 'string' || typeof baseTel.architectureGrammarHash !== 'string') {
    mismatches.push('missing architectureGrammarHash metadata');
  } else if (curTel.architectureGrammarHash !== baseTel.architectureGrammarHash) {
    mismatches.push('architectureGrammarHash mismatch');
  }

  // Full camera transform check: x, y, z, yaw, pitch, fov, mode.
  const curCam = curTel.resolvedCamera;
  const baseCam = baseTel.resolvedCamera;
  if (!curCam || !baseCam) {
    mismatches.push('missing resolvedCamera metadata');
  } else {
    if (!close(curCam.x, baseCam.x, 0.05) || !close(curCam.z, baseCam.z, 0.05) || !close(curCam.y, baseCam.y, 0.1)) {
      mismatches.push(`camera position mismatch (${curCam.x},${curCam.y},${curCam.z} !== ${baseCam.x},${baseCam.y},${baseCam.z})`);
    }
    if (!close(curCam.yaw, baseCam.yaw, 0.01) || !close(curCam.pitch, baseCam.pitch, 0.01)) {
      mismatches.push(`camera orientation mismatch (yaw/pitch)`);
    }
    if (!close(curCam.fov, baseCam.fov, 0.05)) {
      mismatches.push(`camera fov ${curCam.fov} !== ${baseCam.fov}`);
    }
    if (curCam.mode !== baseCam.mode) {
      mismatches.push(`camera mode ${curCam.mode} !== ${baseCam.mode}`);
    }
  }

  // Complete quality profile including renderPath.
  const curProf = curTel.qualityProfile;
  const baseProf = baseTel.qualityProfile;
  if (!curProf || !baseProf) {
    mismatches.push('missing qualityProfile metadata');
  } else {
    if (curProf.postPreset !== baseProf.postPreset
      || curProf.renderPath !== baseProf.renderPath
      || curProf.contactOcclusion !== baseProf.contactOcclusion) {
      mismatches.push(`qualityProfile mismatch (${JSON.stringify(curProf)} !== ${JSON.stringify(baseProf)})`);
    }
  }

  // Complete effective lighting & weather state.
  const curLight = curTel.lightingState;
  const baseLight = baseTel.lightingState;
  if (!curLight || !baseLight) {
    mismatches.push('missing lightingState metadata');
  } else if (
    !close(curLight.hour, baseLight.hour, 0.05)
    || curLight.weatherMode !== baseLight.weatherMode
    || !close(curLight.weatherIntensity, baseLight.weatherIntensity, 0.05)
  ) {
    mismatches.push(`lightingState mismatch (${JSON.stringify(curLight)} !== ${JSON.stringify(baseLight)})`);
  }

  return mismatches;
}

/**
 * Splits benchmark evaluation into explicit independent gates so a capture
 * cannot claim acceptance while violating performance, traversal, or strict
 * comparison budgets.
 */
export function evaluateSettlementLabGates(report, budgets = DEFAULT_PERFORMANCE_BUDGETS) {
  const release = report.releaseAcceptance === true;
  const sourceUnchanged = (!release && !report.sourceAfterCapture)
    || (typeof report.source?.sourceSha === 'string' && report.source.sourceSha.length > 0
      && report.source.sourceSha === report.sourceAfterCapture?.sourceSha
      && (report.source.sourceSnapshot?.sha256 ?? null) === (report.sourceAfterCapture?.sourceSnapshot?.sha256 ?? null)
      && JSON.stringify(report.source?.dirtyFiles ?? []) === JSON.stringify(report.sourceAfterCapture?.dirtyFiles ?? []));

  const coverageFailures = release ? releaseCoverageFailures(report) : [];
  const expectedShotCount = report.expectedShotCount ?? 0;
  const capturedShotCount = (report.shots ?? []).filter((s) => s.captured === true && !s.captureFailure).length;
  const capturedDiagModes = new Set((report.shots ?? []).filter((s) => s.captured === true && !s.captureFailure).map((s) => s.mode));
  const diagnosticsComplete = (report.diagnosticModes ?? []).every((m) => capturedDiagModes.has(m));

  const capturePassed = !report.failure
    && (report.errors?.count ?? 0) === 0
    && sourceUnchanged
    && (!release || (report.source?.dirtyFiles?.length === 0 && report.sourceAfterCapture?.dirtyFiles?.length === 0))
    && expectedShotCount > 0
    && capturedShotCount === expectedShotCount
    && diagnosticsComplete
    && coverageFailures.length === 0;

  const comparisonPassed = !report.compareAgainst
    || ((!release || report.strictCompare === true) && (report.shots ?? []).every((s) => !s.comparisonFailed));

  const traversalFailures = [];
  if (release && !report.traversal) traversalFailures.push('missing required traversal');
  if (report.traversal) {
    const minDist = report.traversal.minRequiredDistance ?? budgets.minTraversalMeters;
    if (!Number.isFinite(report.traversal.distanceTravelled) || report.traversal.distanceTravelled < minDist) {
      traversalFailures.push(`traversal distance ${report.traversal.distanceTravelled} m < ${minDist} m`);
    }
    if (report.traversal.blocked) traversalFailures.push('traversal blocked');
  }
  const foundationFailures = [];
  const unresolved = report.foundationStatus?.unresolvedEntrances;
  const unresolvedRoutes = report.foundationStatus?.unresolvedAccessRoutes;
  if (release && !Array.isArray(unresolvedRoutes)) foundationFailures.push('missing pedestrian route evidence');
  if (Array.isArray(unresolvedRoutes) && unresolvedRoutes.length) foundationFailures.push(`${unresolvedRoutes.length} unresolved pedestrian routes`);
  if (release && !Array.isArray(unresolved)) foundationFailures.push('missing foundation evidence');
  if (Array.isArray(unresolved) && unresolved.length) foundationFailures.push(`${unresolved.length} unresolved entrances`);
  const correctnessPassed = capturePassed && traversalFailures.length === 0 && foundationFailures.length === 0;

  const performanceFailures = [];
  if (!Number.isFinite(report.startupMs)) performanceFailures.push('missing startupMs');
  if (Number.isFinite(report.startupMs) && report.startupMs > budgets.maxStartupMs) {
    performanceFailures.push(`startupMs ${report.startupMs} > ${budgets.maxStartupMs}`);
  }
  for (const shot of (report.shots ?? []).filter((s) => s.mode === 'D00')) {
    const t = shot.telemetry;
    if (!t) {
      performanceFailures.push(`${shot.name}: missing telemetry`);
      continue;
    }
    for (const key of ['fps', 'p95FrameMs', 'p99FrameMs']) {
      if (!Number.isFinite(t[key])) performanceFailures.push(`${shot.name}: missing ${key}`);
    }
    if (release) {
      if (!Number.isInteger(t.frames) || t.frames < 120) performanceFailures.push(`${shot.name}: insufficient CPU frame samples`);
      if (!Number.isInteger(t.gpuSampleCount) || t.gpuSampleCount < 4) performanceFailures.push(`${shot.name}: insufficient GPU timestamp samples`);
      if (!Number.isFinite(t.gpuFrameMs) || t.gpuFrameMs > budgets.maxGpuFrameMs) performanceFailures.push(`${shot.name}: missing or excessive GPU frame time`);
      const bytes = t.memory?.rendererTotalBytes;
      if (!Number.isFinite(bytes) || bytes > budgets.maxGpuMemoryBytes) performanceFailures.push(`${shot.name}: missing or excessive renderer memory`);
    }
    if (Number.isFinite(t.fps) && t.fps < budgets.minFps) performanceFailures.push(`${shot.name}: fps ${t.fps} < ${budgets.minFps}`);
    if (Number.isFinite(t.p95FrameMs) && t.p95FrameMs > budgets.maxP95Ms) performanceFailures.push(`${shot.name}: p95 ${t.p95FrameMs} > ${budgets.maxP95Ms}`);
    if (Number.isFinite(t.p99FrameMs) && t.p99FrameMs > budgets.maxP99Ms) performanceFailures.push(`${shot.name}: p99 ${t.p99FrameMs} > ${budgets.maxP99Ms}`);
  }
  if (report.traversal) {
    const tr = report.traversal;
    for (const key of ['fps', 'p95FrameMs', 'p99FrameMs']) {
      if (!Number.isFinite(tr[key])) performanceFailures.push(`traversal: missing ${key}`);
    }
    if (release && (!Number.isInteger(tr.gpuSampleCount) || tr.gpuSampleCount < 4 || tr.durationSeconds < 30 || !Number.isFinite(tr.durationSeconds))) performanceFailures.push('traversal: insufficient duration or GPU samples');
    if (release && (!Number.isFinite(tr.gpuFrameMs) || tr.gpuFrameMs > budgets.maxGpuFrameMs)) performanceFailures.push('traversal: missing or excessive GPU frame time');
    if (Number.isFinite(tr.fps) && tr.fps < budgets.minFps) performanceFailures.push(`traversal: fps ${tr.fps} < ${budgets.minFps}`);
    if (Number.isFinite(tr.p95FrameMs) && tr.p95FrameMs > budgets.maxP95Ms) performanceFailures.push(`traversal: p95 ${tr.p95FrameMs} > ${budgets.maxP95Ms}`);
    if (Number.isFinite(tr.p99FrameMs) && tr.p99FrameMs > budgets.maxP99Ms) performanceFailures.push(`traversal: p99 ${tr.p99FrameMs} > ${budgets.maxP99Ms}`);
  }
  const performancePassed = performanceFailures.length === 0;

  const visualReviewPassed = report.visualReview?.approved === true
    && Boolean(report.visualReview.reviewer?.trim())
    && typeof report.captureFingerprint === 'string'
    && report.visualReview.fingerprint === report.captureFingerprint ? true : null;
  const acceptancePassed = capturePassed && comparisonPassed && correctnessPassed && performancePassed
    && (!release || visualReviewPassed === true);

  return {
    capturePassed,
    comparisonPassed,
    correctnessPassed,
    performancePassed,
    visualReviewPassed,
    acceptancePassed,
    sourceUnchanged,
    coverageFailures,
    traversalFailures,
    foundationFailures,
    performanceFailures,
  };
}
