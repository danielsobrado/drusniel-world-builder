import { readFileSync, writeFileSync } from 'node:fs';
import yaml from 'js-yaml';

const source = 'config/interior-vessels.yaml';
const config = yaml.load(readFileSync(source, 'utf8'));
writeFileSync('src/editor/world/settlements/view/interior/VesselProfiles.generated.js',
  `// Generated from ${source} by scripts/generate-interior-vessels.mjs.\nexport const VESSELS = ${JSON.stringify(config)};\n`);
