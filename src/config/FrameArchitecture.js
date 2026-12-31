import defaults from './FrameArchitecture.generated.js';

export function frameOptions(search) {
  const params = new URLSearchParams(search);
  const settings = { ...defaults };
  for (const key of Object.keys(settings)) {
    if (typeof settings[key] !== 'boolean') continue;
    const value = params.get(key) ?? (key === 'streetProbe' ? null : params.get('frameArchitecture'));
    if (value === '0' || value === '1') settings[key] = value === '1';
  }
  if (settings.streetProbe) settings.streetCull = true;
  return Object.freeze(settings);
}

export const frame = frameOptions(globalThis.location?.search ?? '');
