const blend = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const unit = (a, fallback) => {
  const length = Math.hypot(...a);
  return length > 1e-5 ? a.map(n => n / length) : fallback;
};
function aligned(a, b) {
  const x = Math.max(-1, Math.min(1, a.reduce((sum, n, i) => sum + n * b[i], 0) * 3));
  return unit(a.map((n, i) => x * n + b[i] * (1 - Math.abs(x))), b);
}

export function hierarchyReference(config, { leaf, spray, branch, crown, distance, softness = 1, handoff = 0, cap = 1 }) {
  let weights = config.rows[0];
  for (let i = 1; i < config.metres.length; i++) {
    const low = config.metres[i - 1];
    const t = Math.max(0, Math.min(1, (distance - low) / (config.metres[i] - low)));
    weights = blend(weights, config.rows[i], t * t * (3 - 2 * t));
  }
  const [l, s, b, c] = blend(weights, config.atlas, handoff);
  const w = Math.min(cap, l * Math.max(0, Math.min(1, softness)));
  const C = unit(crown, [0, 1, 0]);
  const B = aligned(branch, C);
  const S = spray ? aligned(spray, B) : B;
  return unit(aligned(leaf, S).map((v, i) => v * w + S[i] * (l + s - w) + B[i] * b + C[i] * c), C);
}
