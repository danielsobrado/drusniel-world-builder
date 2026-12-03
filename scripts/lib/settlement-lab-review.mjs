import { createHash } from 'node:crypto';

export function sha256(data) {
  return createHash('sha256').update(data).digest('hex');
}

export function captureFingerprint(report) {
  const { captureFingerprint: _fingerprint, visualReview: _review, gates: _gates, passed: _passed, coverage: _coverage, ...evidence } = report;
  return sha256(JSON.stringify(evidence));
}
