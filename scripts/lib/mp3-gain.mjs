/** One step of an MP3 frame's global gain, in decibels: 2^(1/4) in amplitude. */
export const GAIN_STEP_DB = 20 * Math.log10(2 ** 0.25);

const BITRATES = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320];
const RATES = [44100, 48000, 32000];
/** Bits of side information of one granule and channel, and where its global gain starts in them. */
const GRANULE_BITS = 59, GAIN_AT = 21;

const readByteAt = (bytes, bit) => {
  const at = bit >> 3, shift = bit & 7;
  return (((bytes[at] << 8) | bytes[at + 1]) >> (8 - shift)) & 0xff;
};
const writeByteAt = (bytes, bit, value) => {
  const at = bit >> 3, shift = 8 - (bit & 7);
  const pair = (((bytes[at] << 8) | bytes[at + 1]) & ~(0xff << shift)) | (value << shift);
  bytes[at] = pair >> 8;
  bytes[at + 1] = pair & 0xff;
};

/**
 * Make an MPEG-1 Layer III file louder or quieter without encoding it again, as mp3gain does.
 *
 * @param {Uint8Array} source
 * @param {number} steps of GAIN_STEP_DB
 * @returns {{ bytes: Buffer, frames: number }}
 */
export function gainMp3(source, steps) {
  const bytes = Buffer.from(source);
  let at = bytes.toString('latin1', 0, 3) === 'ID3'
    ? 10 + ((bytes[6] << 21) | (bytes[7] << 14) | (bytes[8] << 7) | bytes[9]) : 0;
  let frames = 0;
  while (at + 40 < bytes.length) {
    if (bytes[at] !== 0xff || (bytes[at + 1] & 0xfe) !== 0xfa) { at += 1; continue; }
    const kbps = BITRATES[bytes[at + 2] >> 4], rate = RATES[(bytes[at + 2] >> 2) & 3];
    if (!kbps || !rate) { at += 1; continue; }
    if (!(bytes[at + 1] & 1)) throw new Error('MP3 frames with a checksum are not supported.');
    const length = Math.floor(144000 * kbps / rate) + ((bytes[at + 2] >> 1) & 1);
    const channels = bytes[at + 3] >> 6 === 3 ? 1 : 2;
    const side = at + 4, sideBytes = channels === 1 ? 17 : 32;
    const tag = bytes.toString('latin1', side + sideBytes, side + sideBytes + 4);
    if (tag !== 'Xing' && tag !== 'Info') {
      const first = side * 8 + (channels === 1 ? 18 : 20);
      for (let part = 0; part < channels * 2; part += 1) {
        const bit = first + part * GRANULE_BITS + GAIN_AT, gain = readByteAt(bytes, bit);
        if (gain) writeByteAt(bytes, bit, Math.max(1, Math.min(255, gain + steps)));
      }
      frames += 1;
    }
    at += length;
  }
  if (!frames) throw new Error('No MPEG-1 Layer III frames found.');
  return { bytes, frames };
}
