"""Fold a short equal-power crossfade across each loop's join and level-match the set.

Run from a scratch folder holding wav/<ground>-<gait>.wav (mono float, decoded
with `ffmpeg -i take.mp3 -ac 1 -ar 44100 -c:a pcm_f32le wav/<name>.wav`); it
writes out/<name>.mp3 and prints each join's click and gap measures
(docs/guides/assets/footstep-loops-2026-12-05.md). Copy out/*.mp3 to public/audio/footstep-loops/.
"""
import glob, os, subprocess, sys, numpy as np
from scipy.io import wavfile
F_SEC, TARGET_DB, PEAK = 0.04, -22.0, 10 ** (-1.5 / 20)
def seam(x, sr):
    """Click: jump at the join over the 99.9th percentile step. Gap: 10 ms RMS at the join over the file's median 10 ms RMS."""
    jump = abs(x[-1] - x[0]) / (np.percentile(np.abs(np.diff(x)), 99.9) + 1e-12)
    w = int(sr * 0.01); wins = np.sqrt(np.mean(x[: len(x) // w * w].reshape(-1, w) ** 2, axis=1))
    join = np.sqrt(np.mean(np.concatenate([x[-w // 2:], x[: w // 2]]) ** 2))
    return jump, 20 * np.log10((join + 1e-9) / (np.median(wins) + 1e-9))
for p in sorted(glob.glob('wav/*.wav')):
    name = os.path.basename(p)[:-4]
    sr, x = wavfile.read(p); x = x.astype(np.float64)
    before = seam(x, sr)
    F = int(sr * F_SEC); t = np.linspace(0, np.pi / 2, F)
    y = x[: len(x) - F].copy()
    y[:F] = x[:F] * np.sin(t) + x[len(x) - F:] * np.cos(t)
    rms = np.sqrt(np.mean(y ** 2)); y *= 10 ** (TARGET_DB / 20) / rms
    if np.abs(y).max() > PEAK: y *= PEAK / np.abs(y).max()
    wavfile.write(f'out/{name}.wav', sr, y.astype(np.float32))
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', f'out/{name}.wav', '-c:a', 'libmp3lame', '-b:a', '96k', f'out/{name}.mp3'], check=True)
    # Check what ships: decode the mp3 back and measure its join and length.
    dec = subprocess.run(['ffmpeg', '-v', 'error', '-i', f'out/{name}.mp3', '-f', 'f32le', '-ac', '1', '-'], capture_output=True, check=True).stdout
    z = np.frombuffer(dec, np.float32).astype(np.float64)
    after = seam(z, sr)
    print(f'{name:18} {len(z)/sr:.3f}s  before jump={before[0]:.2f} join={before[1]:+.1f}dB  after jump={after[0]:.2f} join={after[1]:+.1f}dB  peak={20*np.log10(np.abs(z).max()):.1f}dB')
