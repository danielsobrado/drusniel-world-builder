/** Corrections of the test scripts in the copy only, for what `main` may not hold yet. Each does nothing once its new line is there. */
import fs from 'node:fs';

const CORRECTIONS = [{
  // A page that Node answers for counts as foreign to a newer Chromium, which then refuses it its own local server.
  file: 'scripts/lib/perf-startup-shield.mjs',
  old: "if (request.method() !== 'GET') return route.fallback();",
  new: "if (request.method() !== 'GET' || request.resourceType() === 'document') return route.fallback();",
}];

/** @returns {string[]} a line for each that was made, or whose place was not found */
export function correctScripts(corrections = CORRECTIONS) {
  return corrections.flatMap((correction) => {
    const text = fs.existsSync(correction.file) ? fs.readFileSync(correction.file, 'utf8') : '';
    if (text.includes(correction.new)) return [];
    if (!text.includes(correction.old)) return [`Not corrected, for its line has changed: ${correction.file}`];
    fs.writeFileSync(correction.file, text.replace(correction.old, () => correction.new));
    return [`Corrected in this copy: ${correction.file}`];
  });
}
