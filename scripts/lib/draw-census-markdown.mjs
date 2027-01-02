const fixed = (value, digits = 2) => (Number.isFinite(value) ? value.toFixed(digits) : '-');
const table = (head, rows) => [`| ${head.join(' | ')} |`, `|${head.map((_, column) => (column ? '---:' : '---')).join('|')}|`,
  ...rows.map(row => `| ${row.join(' | ')} |`)].join('\n');
const families = (group) => [...new Set(group.kinds.map(kind => kind.family))].join(', ').slice(0, 90);
const sum = (groups) => groups.reduce((total, group) => total + group.ms, 0);
const cell = (text) => String(text).replaceAll('|', '/');

const paceRow = (name, report) => [name, fixed(report.summary.phases.render?.p50Ms), fixed(report.summary.phases.render?.p95Ms),
  fixed(report.summary.dt.p50Ms), fixed(report.summary.dt.p95Ms)];

function captureSection({ settings, summary, index }) {
  const { rows, minimumSavingMs } = settings;
  const merges = Object.entries(summary.merges).flatMap(([name, merge]) => [
    `### ${name}: needs ${merge.needs}`, '',
    `All groups together: at most ${fixed(merge.atMost)} ms, likely ${fixed(merge.likely)} ms. `
      + `Groups that reach ${minimumSavingMs} ms alone: ${merge.worthIt.length}.`, '',
    table(['Group', 'Draws', 'Removed', 'At most ms', 'Likely ms'], merge.groups.slice(0, rows).map(group => [
      cell(`${group.kinds[0].pass}: ${families(group)}`), fixed(group.draws, 1), fixed(group.removedDraws, 1),
      fixed(group.atMost, 3), fixed(group.likely, 3)])), '']);
  const share = (ms) => `${fixed(ms / sum(summary.passes) * 100, 1)}%`;
  return [
    `## Counted run ${index + 1}`, '',
    `${summary.frames} frames. Median frame: ${summary.drawsP50} draws, ${fixed(summary.msP50)} ms. `
      + `Draws sent for the first time add ${fixed(summary.firstMsMean)} ms on average and are kept apart.`, '',
    `Stages: ${Object.entries(summary.stages).map(([stage, ms]) => `${stage} ${fixed(ms)}`).join(', ')} ms.`, '',
    table(['Pass', 'Draws', 'Commands', 'ms', 'First use ms'], summary.passes.slice(0, rows).map(pass => [
      cell(pass.key), fixed(pass.draws, 1), fixed(pass.commands, 1), fixed(pass.ms), fixed(pass.firstMs)])), '',
    table(['Pass · material · family', 'Draws', 'ms', 'µs a draw', 'Encode ms', 'First use ms'],
      summary.materials.slice(0, rows).map(group => [cell(group.key), fixed(group.draws, 1), fixed(group.ms, 3),
        fixed(group.ms / group.draws * 1000, 0), fixed(group.stages.encode, 3), fixed(group.firstMs, 3)])), '',
    '### What one change could save', '',
    'Draws of one material become one; the share is of all drawing time in this run.', '',
    table(['Owner', 'Draws', 'Removed', 'ms', 'At most ms', 'Likely ms', 'At most share'],
      summary.owners.slice(0, rows).map(owner => [cell(owner.key), fixed(owner.draws, 1), fixed(owner.removedDraws, 1), fixed(owner.ms),
        fixed(owner.atMost), fixed(owner.likely), share(owner.atMost)])), '',
    `### Slowest ${summary.slowest.frames} frames`, '',
    table(['Pass · material · family', 'Draws', 'Usual ms', 'ms', 'First use ms'],
      summary.slowest.groups.slice(0, rows).map(group => [cell(group.key), fixed(group.draws, 1), fixed(group.usual, 3),
        fixed(group.ms, 3), fixed(group.firstMs, 3)])), '',
    ...merges,
  ];
}

export function drawCensusMarkdown({ settings, clean, counted, summaries }) {
  const { adapter, capture } = counted[0];
  const invalid = [...clean, ...counted].filter(report => report.scenario.settle?.settled !== true || report.capture.browserErrors.count > 0);
  return [
    '# Draw census', '',
    `Route ${counted[0].scenario.id}, ${capture.viewport.width} x ${capture.viewport.height}, adapter ${adapter.description || adapter.architecture || adapter.vendor}.`,
    ...(invalid.length ? ['', `${invalid.length} run(s) did not settle or had browser errors: do not use them.`] : []), '',
    table(['Run', 'Render p50', 'Render p95', 'Frame p50', 'Frame p95'], [
      ...clean.map((report, index) => paceRow(`clean ${index + 1}`, report)),
      ...counted.map((report, index) => paceRow(`counted ${index + 1}`, report))]), '',
    'Counting slows a frame: take pace from the clean runs, and the shares of each material from the counted ones.', '',
    ...summaries.flatMap((summary, index) => captureSection({ settings, summary, index })),
  ].join('\n');
}
