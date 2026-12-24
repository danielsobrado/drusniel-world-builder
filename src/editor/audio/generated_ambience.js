/**
 * Files of a sound in public/audio/ambience/ (see its README.md), as paths a
 * SampleBank takes: they start at the site root, not at the bank's own folder.
 *
 * @param {string} name a bed or shot of config/generated-sounds.yaml
 * @param {number} count how many of them there are
 */
export const generatedSounds = (name, count) => Array.from(
  { length: count },
  (_, index) => `/audio/ambience/${name}-${String(index + 1).padStart(2, '0')}.mp3`,
);
