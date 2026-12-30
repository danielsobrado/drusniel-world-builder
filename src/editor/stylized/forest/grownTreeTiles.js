/**
 * Biomes a tree variant may stand in. One grown by the Valleys Lab (`grown`) keeps only those that
 * `valleysBiomes` (config/labs.yaml) names: elsewhere the authored trees of the same species draw.
 */
export function grownTreeTiles(definition, tileIds, valleysBiomes = []) {
  return definition.grown ? tileIds.filter(tile => valleysBiomes.includes(tile)) : tileIds;
}
