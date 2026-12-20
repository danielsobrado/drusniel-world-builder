// Semantic material slot → P1 recipe family. An exact family wins, then a generic
// alias (stone→limestone, wood→oak, …). Anything else keeps the host material: null.

/** @returns {string|null} */
export function resolveRecipeFamily(semantic, table) {
  if (typeof semantic !== 'string' || !semantic) return null;
  if (table.families[semantic]) return semantic;
  return table.aliases[semantic.toLowerCase()] ?? null;
}
