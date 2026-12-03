const FIELD_NAMES = ['waterField', 'waterFlow', 'waterAppearance'];

function samePixels(current, incoming) {
  if (current.length !== incoming.length) return false;
  for (let i = 0; i < current.length; i++) {
    if (current[i] !== incoming[i]) return false;
  }
  return true;
}

/** Exact comparison for integer-encoded water textures. New pages retain the fast full upload. */
export function planWaterFieldUpload(slot, page) {
  const samePage = slot.uploadedPage === page;
  const fields = [];
  let bytes = 0;
  for (const name of FIELD_NAMES) {
    const current = slot[`${name}Pixels`], incoming = page[`${name}Pixels`];
    if (!samePage || !samePixels(current, incoming)) {
      fields.push(name);
      bytes += current.byteLength;
    }
  }
  return { fields, bytes };
}

export function applyWaterFieldUpload(slot, page, plan) {
  for (const name of plan.fields) {
    slot[`${name}Pixels`].set(page[`${name}Pixels`]);
    slot[`${name}Texture`].needsUpdate = true;
  }
}
