"""Trim, fade and level-match the generated biome calls.

Run from a scratch folder holding raw/<call>-NN.mp3 (as generated); writes
out/<call>-NN.mp3 (mono, 96 kb/s) and prints each take's length and levels
(docs/guides/world/biome-calls-2026-12-24.md). Copy out/*.mp3 to public/audio/biome-calls/.
"""
import glob, os, subprocess, numpy as np
from scipy.io import wavfile
SR, TARGET_DB, PEAK, GATE_DB, FADE = 44100, -20.0, 10 ** (-1.5 / 20), -45.0, 0.03
os.makedirs('out', exist_ok=True)
for p in sorted(glob.glob('raw/*.mp3')):
    name = os.path.basename(p)[:-4]
    pcm = subprocess.run(['ffmpeg', '-v', 'error', '-i', p, '-f', 'f32le', '-ac', '1', '-ar', str(SR), '-'], capture_output=True, check=True).stdout
    x = np.frombuffer(pcm, np.float32).astype(np.float64)
    # Trim leading and trailing stretches quieter than GATE_DB below the take's peak (10 ms windows).
    w = int(SR * 0.01); n = len(x) // w
    env = np.sqrt(np.mean(x[: n * w].reshape(n, w) ** 2, axis=1))
    loud = np.nonzero(20 * np.log10(env / (env.max() + 1e-12) + 1e-12) > GATE_DB)[0]
    y = x[max(loud[0] - 2, 0) * w: min(loud[-1] + 6, n) * w].copy()
    f = int(SR * FADE); ramp = np.linspace(0, 1, f)
    y[:f] *= ramp; y[-f:] *= ramp[::-1]
    # Level by the RMS of the active (gated) part, so a short call is not boosted by its silences.
    e = np.sqrt(np.mean(y[: len(y) // w * w].reshape(-1, w) ** 2, axis=1))
    active = e[20 * np.log10(e / (e.max() + 1e-12) + 1e-12) > -30]
    y *= 10 ** (TARGET_DB / 20) / np.sqrt(np.mean(active ** 2))
    if np.abs(y).max() > PEAK: y *= PEAK / np.abs(y).max()
    wavfile.write(f'out/{name}.wav', SR, y.astype(np.float32))
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', f'out/{name}.wav', '-c:a', 'libmp3lame', '-b:a', '96k', f'out/{name}.mp3'], check=True)
    os.remove(f'out/{name}.wav')
    print(f'{name:18} {len(x)/SR:.2f}s -> {len(y)/SR:.2f}s  peak={20*np.log10(np.abs(y).max()):.1f}dB')
