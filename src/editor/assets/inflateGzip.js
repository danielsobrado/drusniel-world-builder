// The data is served pre-gzipped. A host that answers with Content-Encoding:
// gzip has already inflated it, and inflating twice fails (as it did for the
// baked terrain, see BakedLandscape.js); otherwise inflate it here.
export async function inflateGzipResponse(response) {
  const encoding = (response.headers.get('content-encoding') ?? '').toLowerCase();
  if (encoding.includes('gzip')) return response.arrayBuffer();
  if (!response.body || typeof globalThis.DecompressionStream === 'undefined') return null;
  const stream = response.body.pipeThrough(new globalThis.DecompressionStream('gzip'));
  return new globalThis.Response(stream).arrayBuffer();
}
