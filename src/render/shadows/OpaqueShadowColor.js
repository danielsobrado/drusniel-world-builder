// Tree, rock, and terrain colours are vec3 (tests/opaqueShadowColor.test.js), so their alpha is always 1.
const OPAQUE_COLOR_KINDS = new Set(['leaf', 'trunk', 'rock', 'terrain']);

/** Lets a caster's shadow skip its colour graph. Its map cutout and masks are kept. */
export function markOpaqueShadowColor(material, kind) {
  if (OPAQUE_COLOR_KINDS.has(kind)) material.userData.opaqueShadowColor = true;
}

/**
 * Pinned Three adapter (r187): a shadow multiplies its alpha by `colorNode.a`, so
 * every caster compiles and runs its whole colour graph in the shadow pass.
 * Marked materials leave the graph out of Three's cached shadow nodes.
 */
export function installOpaqueShadowColor(renderer) {
  const original = renderer._getShadowNodes;
  if (typeof original !== 'function') return;
  renderer._getShadowNodes = function (material) {
    const { colorNode } = material;
    if (!colorNode || !material.userData.opaqueShadowColor) return original.call(this, material);
    material.colorNode = null;
    try { return original.call(this, material); }
    finally { material.colorNode = colorNode; }
  };
}
