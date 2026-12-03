import { isDeepStrictEqual } from 'node:util';

export function compareCaptureIdentity(a, b) {
  const problems = [];
  if (!a?.ready || !b?.ready || a.backend !== 'webgpu' || b.backend !== 'webgpu') problems.push('Render readiness/backend mismatch.');
  if (!a?.position || !b?.position || Math.hypot(...a.position.map((v, i) => v - b.position[i])) > 0.05) problems.push('Camera position mismatch.');
  if (!a?.quaternion || !b?.quaternion || a.quaternion.some((v, i) => Math.abs(v - b.quaternion[i]) > 0.0001)) problems.push('Camera orientation mismatch.');
  if (!Number.isFinite(a?.fov) || !Number.isFinite(b?.fov) || Math.abs(a.fov - b.fov) > 0.0001) problems.push('Camera FOV mismatch.');
  for (const key of ['biome', 'animationSeconds', 'sky', 'weather', 'placements']) {
    if (a?.[key] === undefined || b?.[key] === undefined || !isDeepStrictEqual(a[key], b[key])) problems.push(key + ' mismatch.');
  }
  if (!Number.isFinite(a?.clock?.hour) || a.clock.hour !== b?.clock?.hour) problems.push('Time mismatch.');
  return problems;
}

export function validatePreviewEvidence(control, candidate) {
  if (control?.mode !== 'control' || candidate?.mode !== 'candidate' || control.impostors !== false || candidate.impostors !== false ||
      control.mappingSha256 !== candidate.mappingSha256 || control.detail !== candidate.detail ||
      !/^[a-f0-9]{64}$/.test(candidate.manifestSha256) || Object.keys(control.routes ?? {}).length ||
      !Object.keys(candidate.routes ?? {}).length || control.configSha256 === candidate.configSha256) {
    throw new Error('Control/candidate servers are not a compatible EZ-Tree comparison pair.');
  }
}
