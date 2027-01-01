/** Did a script that takes pictures really take them? Some end without an error and without a picture. */
const firstLine = (text) => `${text}`.split('\n')[0].slice(0, 200);

const PROOFS = {
  looks(job, report, pictures) {
    const failed = report.shots?.find((shot) => shot.failure), missing = job.asked.filter((name) => !pictures.includes(`${name}.png`));
    if (report.failure) return firstLine(report.failure);
    if (failed) return `${failed.name}: ${firstLine(failed.failure)}`;
    return missing.length ? `no picture of ${missing.join(', ')}` : '';
  },
  people(job, report) {
    const towns = report.towns ?? [], empty = towns.find((town) => !town.shots?.length);
    if (empty) return `nobody stood for a picture in ${empty.name ?? empty.id}`;
    return towns.length < job.asked ? `only ${towns.length} of ${job.asked} places` : '';
  },
  rooms(job, report) {
    for (const arm of report.arms ?? []) {
      const missing = job.asked.filter((kind) => !arm.rooms.some((room) => room.kind === kind));
      if (missing.length) return `no ${missing.join(', ')} with "${arm.name}"`;
      const bad = arm.rooms.find((room) => !room.stills?.length || !(room.walk?.frame?.p50 > 0) || !(room.walk?.gpu?.p95 > 0));
      if (bad) return `${bad.kind} with "${arm.name}" has no pictures or no times`;
    }
    return report.arms?.length ? '' : 'no room was entered';
  },
  flicker(job, report) {
    const broken = report.scenes?.find((scene) => scene.error);
    return broken ? `${broken.id}: ${firstLine(broken.error)}` : report.scenes?.length ? '' : 'no scene was looked at';
  },
};
const WITHOUT_PICTURES = new Set(['flicker']);

/**
 * @param {{ proof?: string, asked?: any }} job
 * @param {{ read: (file: string) => any, pictures: () => string[] }} folder
 * @returns {string} what is missing, or nothing
 */
export function missingProof(job, { read, pictures }) {
  if (!job.proof) return '';
  const report = read('report.json'), files = pictures();
  if (!report) return 'it left no report';
  return PROOFS[job.proof](job, report, files) || (files.length || WITHOUT_PICTURES.has(job.proof) ? '' : 'it left no picture');
}
