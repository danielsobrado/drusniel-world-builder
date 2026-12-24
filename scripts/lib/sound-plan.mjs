/**
 * Every file config/generated-sounds.yaml asks for.
 *
 * @returns {{ name: string, file: string, prompt: string, seconds: number, loop: boolean, rms: number, match?: string, music: ?string }[]}
 */
export function plannedSounds({ groups }) {
  return Object.values(groups).flatMap((group) => Object.entries(group.sounds).flatMap(([name, sound]) => {
    const takes = sound.takes ?? (sound.prompts.length > 1 ? 1 : group.takes ?? 1);
    return Array.from({ length: takes }, () => sound.prompts).flat().map((prompt, index) => ({
      name,
      file: `${group.folder}/${name}-${String(index + 1).padStart(2, '0')}.mp3`,
      prompt: `${prompt}. ${sound.suffix ?? group.suffix}`,
      music: group.music ?? null,
      seconds: sound.seconds ?? group.seconds,
      loop: group.loop ?? false,
      rms: group.rms,
      match: sound.match,
    }));
  }));
}
