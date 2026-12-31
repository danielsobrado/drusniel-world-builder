/**
 * Biomes a tree variant may stand in. One made from a lab's tree (`grown` names the lab) keeps only those that
 * config/labs.yaml lists for it: elsewhere the authored trees of the same species draw.
 */
export function grownTreeTiles(definition, tileIds, biomes = {}) {
  return definition.grown ? tileIds.filter(tile => biomes[definition.grown]?.includes(tile)) : tileIds;
}
