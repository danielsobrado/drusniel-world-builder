const median = values => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
const mean = (a, b) => (a + b) / 2;

export function perfMetrics(report) {
  const gpu = report.gpuRender;
  const summary = report.summary;
  if (!gpu?.supported || gpu.error || !(gpu.total?.samples > 0) || !(summary?.frameCount > 0)
    || summary.frameBufferComplete !== true) throw new Error('incomplete frame or GPU samples');
  const metrics = {
    gpuP50Ms: gpu.total.p50Ms, gpuP95Ms: gpu.total.p95Ms, cpuP95Ms: report.cpuUpdate?.p95Ms,
    frameP95Ms: summary.dt?.p95Ms, hitchCount: summary.hitchCount,
  };
  for (const [name, value] of Object.entries(metrics)) {
    if (!Number.isFinite(value) || (name === 'hitchCount' ? value < 0 || !Number.isInteger(value) : value <= 0)) {
      throw new Error(`invalid timing ${name}`);
    }
  }
  return metrics;
}

/** One stage and one route only. Keep the paired deltas so a reviewer can reproduce the verdict. */
export function scoreRoute(samples, limits) {
  const { stage, route } = samples[0];
  const count = samples.length / 4;
  if (![limits.blocks, limits.extendedBlocks].includes(count)) throw new Error('incomplete ABBA blocks');
  const blocks = [];
  for (let i = 0; i < samples.length; i += 4) {
    const group = samples.slice(i, i + 4);
    if (group.map(item => item.slot).join() !== 'A1,B1,B2,A2' || group.some(item =>
      item.block !== i / 4 + 1 || item.stage !== stage || item.route.pose !== route.pose)) throw new Error('mixed or misordered ABBA');
    blocks.push(group.map(item => item.metrics));
  }
  const scores = {};
  const frame = side => median(blocks.map(block => mean(block[side].frameP95Ms, block[3 - side].frameP95Ms)));
  const control = frame(0), candidate = frame(1);
  const gates = ['gpuP50Ms', 'gpuP95Ms', 'cpuP95Ms', 'frameP95Ms', 'hitchCount'];
  for (const key of gates) {
    const limit = key === 'hitchCount' ? 0 : limits[key];
    const deltas = blocks.map(([a1, b1, b2, a2]) => mean(b1[key], b2[key]) - mean(a1[key], a2[key]));
    if (!Number.isFinite(limit) || !deltas.every(Number.isFinite)) throw new Error(`missing metric or limit ${key}`);
    const passing = deltas.filter(delta => delta <= limit + 1e-9).length;
    const split = passing > 0 && passing < count;
    const value = median(deltas);
    const status = split && count === limits.blocks ? 'EXTEND'
      : split && passing < limits.minPassingOfExtended ? 'INCONCLUSIVE' : value <= limit + 1e-9 ? 'PASS' : 'FAILED';
    scores[key] = { limit, deltas, median: value, passing, status };
  }
  const states = Object.values(scores).map(score => score.status);
  const overBudget = control <= limits.frameBudgetMs && candidate > limits.frameBudgetMs;
  const status = states.includes('EXTEND') ? 'EXTEND' : overBudget || states.includes('FAILED') ? 'FAILED'
    : states.includes('INCONCLUSIVE') ? 'INCONCLUSIVE' : 'PASS';
  return { stage, pose: route.pose, status, control, candidate, baselineDeficitMs: Math.max(0, control - limits.frameBudgetMs), scores };
}
