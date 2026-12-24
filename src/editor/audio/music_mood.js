/** Metres or shares to go in at, and the wider ones to come out at, so that a border does not flicker. */
const within = (distance, [enter, leave], inside, edge) => distance < edge(inside ? leave : enter);

/**
 * The mood of the score for where the player is, or null for none.
 *
 * @param {object} config config/music.yaml
 * @param {object} scene
 * @param {boolean} scene.playing whether somebody walks the world
 * @param {boolean} [scene.battle]
 * @param {?{ archetypeKey: string }} [scene.site] the place below ground they are in
 * @param {?{ distance: number, radius: number }} [scene.town] the nearest town, metres
 * @param {?{ distance: number, radius: number }} [scene.place] the nearest ruin, tower, camp or den
 * @param {number} [scene.tile] the biome round them
 * @param {boolean} [scene.night]
 * @param {?string} [current] the mood now
 */
export function musicMood(config, { playing, battle = false, site = null, town = null, place = null, tile, night = false }, current = null) {
  if (!playing) return null;
  if (battle) return 'battle';
  if (site) return config.sites[site.archetypeKey] ?? 'deep';
  if (town && within(town.distance, config.town, config.moods[current]?.family === 'town', (share) => share * town.radius)) return night ? 'townNight' : 'town';
  if (place && within(place.distance, config.place, current === 'ruin', (metres) => place.radius + metres)) return 'ruin';
  if (night) return 'night';
  return config.biomes.find(({ ids }) => ids.includes(tile))?.mood ?? config.open;
}
