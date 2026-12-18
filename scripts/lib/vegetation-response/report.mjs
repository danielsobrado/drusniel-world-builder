/**
 * Report checks shared by live runs and --validate-only. A capture report must name its arm,
 * its frozen source and a non-empty sample set; the summary carries every command and exit
 * code. Pure apart from the caller's writer.
 */
const SHA = /^[0-9a-f]{40}$/, DIGEST = /^[0-9a-f]{64}$/;

export function validateCaptureReport(report, expected) {
  const problems = [];
  if (!report || typeof report !== 'object') return ['report is missing'];
  if (report.arm !== expected.arm) problems.push(`wrong arm ${report.arm} (expected ${expected.arm})`);
  if (!SHA.test(report.source?.sourceSha ?? '')) problems.push('missing source SHA');
  if (!DIGEST.test(report.source?.sourceSnapshot?.sha256 ?? '')) problems.push('missing source snapshot hash');
  if (!Array.isArray(report.samples) || report.samples.length === 0) problems.push('empty samples');
  else if (report.samples.some(sample => !Number.isFinite(sample.pixels) || sample.pixels <= 0)) problems.push('empty sample region');
  if (expected.effective && report.vegetationResponse?.requested !== expected.effective) {
    problems.push(`effective arm ${report.vegetationResponse?.requested ?? 'none'} (expected ${expected.effective})`);
  }
  return problems;
}

export function syntheticCaptureReport(capture) {
  return {
    arm: capture.arm,
    source: { sourceSha: 'a'.repeat(40), sourceSnapshot: { sha256: 'b'.repeat(64) } },
    vegetationResponse: { requested: capture.arm },
    samples: [{ region: 'clear', pixels: 256 }],
  };
}

/** Negative controls: each must be rejected, or the check itself is broken. */
export function syntheticNegativeReports(capture) {
  const good = syntheticCaptureReport(capture);
  return {
    emptySamples: { ...good, samples: [] },
    missingSource: { ...good, source: { sourceSha: 'a'.repeat(40) } },
    wrongArm: { ...good, arm: capture.arm === 'all' ? 'off' : 'all', vegetationResponse: { requested: 'all' } },
    emptyRegion: { ...good, samples: [{ region: 'clear', pixels: 0 }] },
  };
}

export function summary({ suite, machine = null, status, commands, captures, failures }) {
  return { schemaVersion: 1, suite, machine, status, finishedAt: new Date().toISOString(), commands, captures, failures };
}
