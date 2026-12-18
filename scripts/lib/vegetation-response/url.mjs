import { parseVegetationResponseSelection } from '../../../src/editor/stylized/forest/vegetationResponseSelection.js';

/**
 * `--vegetationResponse ARM` for the existing visual runners: validated here, forwarded on
 * the page navigation only (never on a snapshot base URL consumed by source checks), and
 * preserving every existing parameter such as `qaVisual`.
 */
export function vegetationResponseArg(value) {
  if (value === undefined || value === null) return null;
  return parseVegetationResponseSelection(value).mode;
}

export function withVegetationResponse(href, selection) {
  const url = new URL(href);
  if (selection !== null && selection !== undefined) url.searchParams.set('vegetationResponse', vegetationResponseArg(selection));
  return url.href;
}

/** Arm reported by the page after startup, logged by each runner. */
export async function readVegetationResponse(page) {
  return page.evaluate(() => window.__worldVisualQa?.vegetationResponse?.() ?? window.__editor?.vegetationResponse?.() ?? null);
}
