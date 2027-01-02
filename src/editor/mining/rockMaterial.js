/** A share from 0 to 1 that belongs to this text and nothing else. */
export function shareOf(text) {
  let hash = 0x811c9dc5;
  for (let at = 0; at < text.length; at += 1) hash = Math.imul(hash ^ text.charCodeAt(at), 0x01000193);
  hash = Math.imul(hash ^ (hash >>> 15), 0x2c1b3c6d);
  return ((hash ^ (hash >>> 13)) >>> 0) / 0x100000000;
}

/** What a rock is made of, by its id: an ore that runs through its host, or the plain host. Settings are config/mining.yaml. */
export function rockMaterial(id, familyId, { hosts, ores }) {
  const host = hosts[familyId];
  let roll = shareOf(id);
  for (const [ore, share] of Object.entries(ores[host] ?? {})) {
    if (roll < share) return { host, ore };
    roll -= share;
  }
  return { host, ore: null };
}

/** Loose rocks of cold lands wear the layered stone of the crags, at this much of their snow; others their own colours. */
export const looseRockSnow = (familyId) => (familyId === 'alpineGranite' ? 0.6 : null);

/** The lab's name of the tool that an item is, or null. */
export const toolOf = (item, { tools }) => tools[item?.tags?.find((tag) => Object.hasOwn(tools, tag))] ?? null;
