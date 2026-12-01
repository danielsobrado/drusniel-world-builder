import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';

/**
 * A long run's completed units, saved after each one so a stopped run can continue.
 * `key` names what the units depend on (source, inputs, selection); a checkpoint with
 * another key is discarded, so a resume never mixes captures of different builds.
 */
export function openRunCheckpoint(file, key, { resume = false } = {}) {
  const serialKey = JSON.stringify(key);
  const previous = resume && existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null;
  const stale = previous && previous.key !== serialKey;
  const state = previous && !stale ? previous : { key: serialKey, units: {} };
  const save = () => {
    writeFileSync(`${file}.tmp`, JSON.stringify(state));
    renameSync(`${file}.tmp`, file);
  };
  save();
  return {
    /** Units carried over from the previous run; 0 when not resuming or the key changed. */
    resumed: Object.keys(state.units).length,
    stale: Boolean(stale),
    get: (id) => state.units[id] ?? null,
    put(id, value) { state.units[id] = value; save(); },
  };
}
