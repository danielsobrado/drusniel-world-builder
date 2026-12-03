import { createHash } from 'node:crypto';

export function sha256(data) {
  return createHash('sha256').update(data).digest('hex');
}

export function captureFingerprint(report) {
  const evidence = { ...report };
  for (const key of ['captureFingerprint', 'visualReview', 'gates', 'passed', 'coverage']) delete evidence[key];
  return sha256(JSON.stringify(evidence));
}
