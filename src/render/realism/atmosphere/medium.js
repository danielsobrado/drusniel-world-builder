// P5 medium (06-atmosphere): validated constants, aerosol amount, densities and phase
// functions. Kilometres throughout; scene metres are converted once by the caller.

const requireNumber = (value, path) => {
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error(`config/visual-realism.yaml parameters.P5.${path}: expected a number (got ${JSON.stringify(value)})`);
  return value;
};

/** Validate and freeze parameters.P5 into the solver's medium description. */
export function resolveAtmosphereParameters(P5) {
  if (!P5?.medium) throw new Error('config/visual-realism.yaml parameters.P5.medium: missing');
  const m = P5.medium;
  const R = requireNumber(m.groundRadiusKm, 'medium.groundRadiusKm');
  const Rt = requireNumber(m.topRadiusKm, 'medium.topRadiusKm');
  if (!(Rt > R)) throw new Error('config/visual-realism.yaml parameters.P5.medium.topRadiusKm: must exceed groundRadiusKm');
  const betaR = m.rayleighScattering.map((v, i) => requireNumber(v, `medium.rayleighScattering[${i}]`));
  const g = requireNumber(m.aerosolG, 'medium.aerosolG');
  if (!(g > -1 && g < 1)) throw new Error('config/visual-realism.yaml parameters.P5.medium.aerosolG: must lie in (-1, 1)');
  const ids = new Set();
  for (const row of P5.regions ?? []) {
    if (ids.has(row.id)) throw new Error(`config/visual-realism.yaml parameters.P5.regions: duplicate id ${row.id}`);
    ids.add(row.id);
  }
  if (!ids.has('temperate')) throw new Error('config/visual-realism.yaml parameters.P5.regions: the temperate default is missing');
  return Object.freeze({
    R, Rt,
    rayleighScaleKm: requireNumber(m.rayleighScaleKm, 'medium.rayleighScaleKm'),
    aerosolScaleKm: requireNumber(m.aerosolScaleKm, 'medium.aerosolScaleKm'),
    betaR: Object.freeze(betaR),
    betaMUnit: requireNumber(m.aerosolScattering, 'medium.aerosolScattering'),
    extMUnit: requireNumber(m.aerosolExtinction, 'medium.aerosolExtinction'),
    g,
    groundAlbedo: requireNumber(m.groundAlbedo, 'medium.groundAlbedo'),
    cameraHeightKmRange: Object.freeze([...m.cameraHeightKmRange]),
    aerosol: Object.freeze({ ...P5.aerosol, clampRange: Object.freeze([...P5.aerosol.clampRange]) }),
    tables: P5.tables,
    segments: Object.freeze({ ...P5.segments }),
    diffuseIterations: P5.diffuseIterations,
    diffuseDirections: P5.diffuseDirections,
    diffuseClamp: P5.diffuseClamp,
    aerialReachKm: P5.aerialReachKm,
    aerialFadeKmRange: Object.freeze([...P5.aerialFadeKmRange]),
    nightBlendDegreesRange: Object.freeze([...P5.nightBlendDegreesRange]),
    quantize: Object.freeze({ ...P5.quantize }),
    rebuildMs: P5.rebuildMs,
    crossfadeMs: P5.crossfadeMs,
    regionSmoothingSeconds: P5.regionSmoothingSeconds,
    regions: Object.freeze(P5.regions.map(r => Object.freeze({ ...r, tint: Object.freeze([...r.tint]) }))),
    localVolumes: Object.freeze({ ...P5.localVolumes, samples: Object.freeze({ ...P5.localVolumes.samples }) }),
  });
}

/** A = clamp(base·(1 + .8·humidity + 1.5·dust), .25, 5). */
export function aerosolAmount(params, baseAerosol, humidity = 0, dust = 0) {
  const { humidityGain, dustGain, clampRange } = params.aerosol;
  const h = Math.min(1, Math.max(0, humidity));
  const d = Math.min(1, Math.max(0, dust));
  return Math.min(clampRange[1], Math.max(clampRange[0], baseAerosol * (1 + humidityGain * h + dustGain * d)));
}

/** The medium for one aerosol amount: per-height scattering and extinction. */
export function createMedium(params, A) {
  const betaM = params.betaMUnit * A;
  const extM = params.extMUnit * A;
  const { betaR, rayleighScaleKm, aerosolScaleKm, g } = params;
  return Object.freeze({
    params, A, betaR, betaM, extM, g,
    rho(h) {
      const height = Math.max(0, h);
      return [Math.exp(-height / rayleighScaleKm), Math.exp(-height / aerosolScaleKm)];
    },
    sigmaS(h) {
      const [rR, rM] = this.rho(h);
      return betaR.map(b => b * rR + betaM * rM);
    },
    sigmaT(h) {
      const [rR, rM] = this.rho(h);
      return betaR.map(b => b * rR + extM * rM);
    },
  });
}

export function phaseRayleigh(mu) {
  return 3 * (1 + mu * mu) / (16 * Math.PI);
}

export function phaseMie(mu, g) {
  return (1 - g * g) / (4 * Math.PI * Math.pow(1 + g * g - 2 * g * mu, 1.5));
}
