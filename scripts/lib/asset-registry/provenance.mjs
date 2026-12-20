import fs from 'node:fs';
import path from 'node:path';
import yaml from 'js-yaml';

export const PROVENANCE_FILE = 'config/asset-provenance.yaml';
const UNVERIFIED = 'LicenseRef-Unverified';

/** Glob to RegExp: `**` spans folders, `*` stays inside one, `{a,b}` is a choice. */
export function globPattern(glob) {
  let source = '';
  for (let index = 0; index < glob.length; index += 1) {
    const char = glob[index];
    if (char === '*' && glob[index + 1] === '*') { source += '.*'; index += 1; }
    else if (char === '*') source += '[^/]*';
    else if (char === '{') source += '(?:';
    else if (char === '}') source += ')';
    else if (char === ',') source += '|';
    else source += char.replace(/[.+?^$()|[\]\\]/g, '\\$&');
  }
  return new RegExp(`^${source}$`);
}

const matcher = (globs) => {
  const patterns = globs.map(globPattern);
  return (file) => patterns.some((pattern) => pattern.test(file));
};

/** Rules for the Poly Haven scans the understory builder turns into GLBs, authors from the lock file. */
async function scanRules(root) {
  const configFile = path.join(root, 'scripts/understory-sources.config.mjs');
  const lockFile = path.join(root, 'assets/source-library/polyhaven.lock.json');
  if (!fs.existsSync(configFile)) return [];
  const { assets } = await import(`file://${configFile.replaceAll('\\', '/')}`);
  const lock = fs.existsSync(lockFile) ? JSON.parse(fs.readFileSync(lockFile, 'utf8')) : { files: [] };
  const authors = new Map(lock.files.map((file) => [file.id, file.authors ?? []]));
  return assets.filter((asset) => asset.model).map((asset) => ({
    id: `polyhaven-${asset.id}`,
    matches: matcher([`assets/runtime-sources/{ground/scans,bushes}/${asset.name}.glb`]),
    title: `Poly Haven ${asset.id}`,
    author: (authors.get(asset.id) ?? []).join(', ') || null,
    url: `https://polyhaven.com/a/${asset.id}`,
    licence: 'CC0-1.0',
    style: 'photoscan',
    builder: 'tools/blender/understory_scans/build_understory_scans.py',
  }));
}

/** The curated provenance rules and licence table, ready to resolve files. */
export async function loadProvenance(root) {
  const document = yaml.load(fs.readFileSync(path.join(root, PROVENANCE_FILE), 'utf8'));
  const rules = [
    ...(await scanRules(root)),
    ...document.sources.map(({ match, ...rule }) => ({ ...rule, matches: matcher(match) })),
  ];
  const aliases = document.licenceAliases.map(({ pattern, licence }) => ({ pattern: new RegExp(pattern, 'i'), licence }));
  const review = document.review.map(({ match, why }) => ({ matches: matcher(match), why }));
  return { licences: document.licences, rules, aliases, review };
}

export function licenceId(provenance, text) {
  if (!text) return null;
  if (provenance.licences[text]) return text;
  return provenance.aliases.find(({ pattern }) => pattern.test(text))?.licence ?? null;
}

const pick = (object, keys) => Object.fromEntries(keys.filter((key) => object[key] != null).map((key) => [key, object[key]]));
const FIELDS = ['title', 'author', 'url', 'licence', 'style', 'builder', 'notes'];

/**
 * A file's provenance: its own rule, the metadata its exporter embedded or a
 * manifest recorded, then whatever it inherits from the file it was made from.
 * Earlier sources win field by field.
 */
export function resolveProvenance(provenance, file, { embedded, recorded, parent }) {
  const rule = provenance.rules.find((candidate) => candidate.matches(file));
  const fromRecord = recorded ? {
    title: recorded.title, author: recorded.author, url: recorded.source, licence: licenceId(provenance, recorded.license),
  } : {};
  const fromEmbedded = embedded ? {
    title: embedded.title, author: embedded.author, url: embedded.url, licence: licenceId(provenance, embedded.licence),
  } : {};
  const merged = { ...pick(parent ?? {}, FIELDS), ...pick(fromEmbedded, FIELDS), ...pick(fromRecord, FIELDS), ...pick(rule ?? {}, FIELDS) };
  return { source: rule?.id ?? parent?.source ?? null, ...merged, licence: merged.licence ?? UNVERIFIED };
}

/** Whether the repository may hold a file, and why not when it may not. */
export function commitPolicy(provenance, licence, bytes, limitBytes) {
  const terms = provenance.licences[licence] ?? provenance.licences[UNVERIFIED];
  if (!terms.commit) return { commit: false, why: terms.why };
  if (bytes != null && bytes > limitBytes) return { commit: false, why: `larger than GitHub's ${Math.round(limitBytes / 1048576)} MB file limit` };
  return { commit: true, why: null };
}
