import { basename } from 'node:path';

const prefix = 'EZ_TREE_RESULT ';
export function parseGenerationResult(stdout) {
  const lines = stdout.split(/\r?\n/).filter(line => line.startsWith(prefix));
  if (lines.length !== 1) throw new Error('Expected exactly one generator result.');
  const result = JSON.parse(lines[0].slice(prefix.length));
  if (!/^[a-f0-9]{64}$/.test(result?.manifestHash) ||
      typeof result.directory !== 'string' || basename(result.directory) !== result.manifestHash ||
      !Number.isSafeInteger(result.prototypes) || result.prototypes <= 0) throw new Error('Invalid generator result.');
  return result;
}

export function assertRepeatableGeneration(first, second) {
  if (first.manifestHash !== second.manifestHash || first.directory !== second.directory || first.prototypes !== second.prototypes) {
    throw new Error('Generator is not reproducible across processes.');
  }
}
