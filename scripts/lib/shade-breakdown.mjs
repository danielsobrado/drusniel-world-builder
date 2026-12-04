/**
 * Rows of pose × mode floor luma per arm, plus each arm's ratio to the first arm at the
 * same pose: the matched-site comparison (never pose against pose).
 */
export function shadeBreakdownTable(arms, modes) {
  const [reference, ...others] = arms;
  const header = ['pose', 'mode', ...arms.map((arm) => arm.name), ...others.map((arm) => `${arm.name}/${reference.name}`)];
  const rows = [header];
  for (const pose of reference?.poses ?? []) {
    for (const mode of modes) {
      const base = pose.floor[mode]?.mean;
      const values = arms.map((arm) => arm.poses.find((p) => p.id === pose.id)?.floor[mode]?.mean);
      const ratios = values.slice(1).map((value) => (Number.isFinite(value) && base > 0 ? (value / base).toFixed(3) : '—'));
      rows.push([pose.id, mode, ...values.map((value) => (Number.isFinite(value) ? value.toFixed(1) : '—')), ...ratios]);
    }
  }
  return rows;
}
