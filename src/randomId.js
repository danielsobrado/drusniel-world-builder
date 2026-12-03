/** Opaque 128-bit IDs also work on HTTP origins where randomUUID is unavailable. */
export function randomId() {
  return Array.from(crypto.getRandomValues(new Uint32Array(4)), word => word.toString(16).padStart(8, '0')).join('');
}
