import fs from 'node:fs';
import path from 'node:path';

const MANIFESTS = Object.freeze({
  runtime: 'assets/runtime-asset-manifest.json',
  extracted: 'assets/extracted/manifest.json',
  wildlife: 'assets/extracted/wildlife-manifest.json',
  characters: 'assets/extracted/character-manifest.json',
});

/** Repository-relative, forward-slashed; absolute paths inside the repository are shortened. */
export function repoPath(root, value) {
  if (!value) return null;
  const slashed = value.replaceAll('\\', '/');
  const rootSlashed = path.resolve(root).replaceAll('\\', '/');
  let relative = slashed.startsWith(`${rootSlashed}/`) ? slashed.slice(rootSlashed.length + 1) : slashed;
  // A GLB keeps the absolute path of the checkout that made it, which may have stood on another drive.
  const elsewhere = `/${path.basename(rootSlashed)}/`;
  if (/^[a-z]:\//i.test(relative) && relative.includes(elsewhere)) relative = relative.slice(relative.indexOf(elsewhere) + elsewhere.length);
  return relative.replace(/^\.?\//, '');
}

function readJson(root, file) {
  const absolute = path.join(root, file);
  return fs.existsSync(absolute) ? JSON.parse(fs.readFileSync(absolute, 'utf8')) : null;
}

/**
 * Each derived GLB's parent and, for sources the manifests describe, the
 * provenance they record — so a file is explained even when its source is not
 * on this machine.
 */
export function readLineage(root) {
  const parents = new Map();
  const recorded = new Map();
  const link = (child, parent, builder) => {
    const from = repoPath(root, child);
    const to = repoPath(root, parent);
    if (from && to && from !== to) parents.set(from, { path: to, builder });
  };

  for (const asset of readJson(root, MANIFESTS.runtime)?.assets ?? []) {
    link(asset.output, asset.source, 'scripts/optimize-runtime-assets.mjs');
  }
  for (const source of readJson(root, MANIFESTS.extracted)?.sources ?? []) {
    const input = repoPath(root, source.input);
    if (source.sourceAsset) recorded.set(input, source.sourceAsset);
    for (const output of source.outputs ?? []) {
      link(output.output, source.input, 'scripts/extract-authored-assets.mjs');
      if (output.published) link(output.published, output.output, 'scripts/optimize-runtime-assets.mjs');
    }
  }
  for (const [name, script] of [['wildlife', 'scripts/prepare-wildlife-assets.mjs'], ['characters', 'scripts/prepare-character-assets.mjs']]) {
    for (const asset of readJson(root, MANIFESTS[name])?.assets ?? []) {
      const input = repoPath(root, asset.input);
      const provenance = asset.sourceAsset ?? asset.provenance ?? (asset.license ? { license: asset.license } : null);
      if (provenance) recorded.set(input, provenance);
      link(asset.prepared, asset.input, script);
      if (asset.published) link(asset.published, asset.prepared, 'scripts/optimize-runtime-assets.mjs');
    }
  }
  return { parents, recorded };
}
