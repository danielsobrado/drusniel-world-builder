// Runtime overrides for the visual realism profile. They may only reduce what the
// config and the device allow (P0 contract). Unknown names are kept so the resolver
// can report them instead of failing startup over a URL typo. `?realismQa=desktop` is the
// explicit desktop QA selection: it describes the run, not a raise past the device.

/**
 * @param {string} search location.search, or '' outside a browser
 * @param {{ mobile?: boolean }} [context]
 * @returns {Readonly<{ disabled: boolean, profile: string|null, off: readonly string[], mobile: boolean, qaProfile: string|null }>}
 */
export function parseVisualOverrides(search = '', { mobile = false } = {}) {
  const params = new URLSearchParams(search);
  const realism = params.get('realism');
  const off = (params.get('realismOff') ?? '').split(',').map(s => s.trim()).filter(Boolean);
  return Object.freeze({
    disabled: realism === '0' || realism === 'false' || realism === 'off',
    profile: params.get('realismProfile') || null,
    off: Object.freeze([...new Set(off)].sort()),
    mobile: Boolean(mobile),
    qaProfile: params.get('realismQa') === 'desktop' ? 'desktop' : null,
  });
}
