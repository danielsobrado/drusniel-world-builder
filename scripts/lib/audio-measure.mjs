import { chromium } from 'playwright';

/** Runs in the page: levels of one decoded file, in dBFS, and how its loop closes. */
async function measureInPage(base64) {
  const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
  const buffer = await new OfflineAudioContext(1, 1, 44100).decodeAudioData(bytes.buffer);
  const channels = Array.from({ length: buffer.numberOfChannels }, (_, i) => buffer.getChannelData(i));
  const window = 441, energies = [];
  let peak = 0;
  for (let start = 0; start + window <= buffer.length; start += window) {
    let sum = 0;
    for (const data of channels) for (let i = start; i < start + window; i += 1) { sum += data[i] ** 2; peak = Math.max(peak, Math.abs(data[i])); }
    energies.push(sum / window / channels.length);
  }
  const loudest = Math.max(...energies, 1e-12);
  // The sounding part only, so that a short call is not raised by the silence round it.
  const active = energies.filter((energy) => energy > loudest * 1e-3);
  const db = (energy) => 10 * Math.log10(energy + 1e-12);
  const mean = (list) => list.reduce((sum, energy) => sum + energy, 0) / Math.max(1, list.length);
  return {
    seconds: buffer.duration, channels: channels.length, peak: 20 * Math.log10(peak + 1e-6), rms: db(mean(active)),
    sounding: active.length / energies.length,
    lead: energies.findIndex((energy) => energy > loudest * 1e-3) / 100,
    // Step in level from the last half second to the first: large where a loop would be heard to restart.
    seam: Math.abs(db(mean(energies.slice(0, 50))) - db(mean(energies.slice(-50)))),
  };
}

/** @param {(measure: (bytes: Uint8Array) => Promise<object>) => Promise<T>} work @template T */
export async function withAudioMeasure(work) {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage();
    return await work((bytes) => page.evaluate(measureInPage, Buffer.from(bytes).toString('base64')));
  } finally {
    await browser.close();
  }
}
