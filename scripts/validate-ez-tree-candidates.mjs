import { loadConfig } from './lib/ez-tree/config.mjs';
import { validateCandidateDirectory } from './lib/ez-tree/validate.mjs';

if (process.argv.length !== 3) throw new Error('Usage: node scripts/validate-ez-tree-candidates.mjs <candidate directory>');
const { manifest, results } = await validateCandidateDirectory(process.argv[2], await loadConfig());
for (const result of results) console.log(`[ez-tree] ${result.file}: ${result.triangles} triangles, ${result.warnings} warnings`);
console.log(`[ez-tree] validated ${manifest.records.length} prototypes`);
