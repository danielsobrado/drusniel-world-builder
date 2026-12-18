import { existsSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { VEGETATION_RESPONSE_SELECTIONS } from '../../../src/editor/stylized/forest/vegetationResponseSelection.js';
import { SUITES } from './manifest.mjs';

/**
 * CLI contract of scripts/run-vegetation-response-qa.mjs (plan V10):
 *   --validate-only                     manifest and synthetic reports; never a browser, server or renderer
 *   --base URL --url URL --suite S --arms A,B --out DIR --machine ID
 *   --suite perf [--release URL] [--stage p0|all]
 */
export const STAGES = Object.freeze(['p0', 'all']);

const checkUrl = (value, name) => {
  let url;
  try { url = new URL(value); } catch { throw new Error(`--${name} must be an absolute URL.`); }
  if (!['http:', 'https:'].includes(url.protocol) || url.search || (url.pathname !== '/' && url.pathname !== '')) {
    throw new Error(`--${name} must be a server origin without path or query.`);
  }
  return url.origin;
};

export function parseVegetationResponseArgs(argv, { exists = existsSync } = {}) {
  const { values } = parseArgs({ args: argv, strict: true, options: {
    'validate-only': { type: 'boolean', default: false },
    base: { type: 'string' }, url: { type: 'string' }, release: { type: 'string' },
    suite: { type: 'string' }, arms: { type: 'string' }, stage: { type: 'string' }, out: { type: 'string' },
    machine: { type: 'string' },
  } });
  if (values['validate-only']) {
    const extra = ['base', 'url', 'release', 'suite', 'arms', 'stage', 'out', 'machine'].filter(key => values[key] !== undefined);
    if (extra.length) throw new Error(`--validate-only takes no other arguments (got --${extra.join(', --')}).`);
    return Object.freeze({ validateOnly: true });
  }
  if (!SUITES.includes(values.suite)) throw new Error(`--suite must be one of ${SUITES.join('|')}.`);
  if (!values.out) throw new Error('--out is required.');
  if (exists(values.out)) throw new Error(`Output directory ${values.out} already exists: use a new batch directory.`);
  const base = checkUrl(values.base ?? '', 'base'), url = checkUrl(values.url ?? '', 'url');
  if (base === url) throw new Error('--base and --url must be different servers.');
  let arms = [];
  if (values.suite === 'perf') {
    if (values.arms) throw new Error('--suite perf compares fixed stages; use --stage instead of --arms.');
    if (values.stage !== undefined && !STAGES.includes(values.stage)) throw new Error(`--stage must be one of ${STAGES.join('|')}.`);
  } else {
    if (values.stage !== undefined || values.release !== undefined) throw new Error('--stage and --release apply to --suite perf only.');
    arms = (values.arms ?? '').split(',').filter(Boolean);
    if (arms.length === 0) throw new Error('--arms is required.');
    for (const arm of arms) {
      if (!VEGETATION_RESPONSE_SELECTIONS.includes(arm) || arm === 'off') throw new Error(`Unsupported arm ${arm}: expected V01..V09, p0 or all.`);
    }
    if (new Set(arms).size !== arms.length) throw new Error('--arms repeats an arm.');
  }
  const release = values.release === undefined ? null : checkUrl(values.release, 'release');
  if (values.suite === 'perf' && values.stage === undefined && release === null) {
    throw new Error('--suite perf without --stage runs every stage and needs --release.');
  }
  // Acceptance is per machine (config/qa/vegetation-response.yaml acceptance.machines).
  if (!values.machine) throw new Error('--machine is required: name the acceptance machine this batch runs on.');
  return Object.freeze({ validateOnly: false, base, url, release, suite: values.suite, arms: Object.freeze(arms), stage: values.stage ?? null, out: values.out, machine: values.machine });
}
