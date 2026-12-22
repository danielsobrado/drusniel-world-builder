/**
 * `maps/` and `settings/` are served from the deployment root by the content
 * library plugin, so they follow Vite's configured base rather than assuming `/`.
 */
export function contentLibraryUrl(relativePath) {
  const base = import.meta.env?.BASE_URL ?? '/';
  return `${base.endsWith('/') ? base : `${base}/`}${relativePath}`;
}

/**
 * Manifests are author-maintained files. Entries missing a name or URL are
 * dropped rather than rendered as "undefined" options, and each URL resolves
 * against the manifest itself so authors can write plain relative filenames and
 * the library keeps working under a non-root deployment base.
 */
export function manifestEntries(value, manifestUrl) {
  if (!Array.isArray(value)) return [];
  const base = new URL(manifestUrl, globalThis.location?.href ?? 'http://localhost/');
  return value.flatMap((entry) => {
    if (typeof entry?.url !== 'string' || entry.url.length === 0) return [];
    if (typeof entry?.name !== 'string' || entry.name.length === 0) return [];
    try {
      return [{ ...entry, url: new URL(entry.url, base).href }];
    } catch {
      return [];
    }
  });
}
