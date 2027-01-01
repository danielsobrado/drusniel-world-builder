"""Takes even ribs out of a tiling texture, which show as corduroy on large plain faces.

  python scripts/remove-texture-ribs.py --scan public/assets/textures/**/*-normal.webp
  python scripts/remove-texture-ribs.py --rows 64 <file.webp>...      (changes the files)

Ribs are a sharp peak in the spectrum at --rows a tile and its multiples; each is lowered to the level around it, so the
grain between them stays. Run it on a plain surface that the scan names;
the rows of bricks, tiles and cobbles are named too and belong there.
"""
import argparse
import glob

import numpy as np
from PIL import Image

SPREAD = 9   # rows a tile on either side of the rib's own frequency: hand-drawn ribs waver
SIDEWAYS = 24
LOUD = 3     # a scan names rows that stand this many times over the spectrum around them


def profile(channel):
    spectrum = np.abs(np.fft.fft(channel - channel.mean(), axis=0)).mean(1)[:len(channel) // 2]
    around = np.array([np.median(spectrum[max(1, k - 20):k + 21]) for k in range(len(spectrum))])
    return spectrum / np.maximum(around, 1e-6)


def without_ribs(channel, rows):
    size, width = channel.shape
    wave = np.fft.fft2(channel)
    loud = np.abs(wave)
    down = np.abs(np.fft.fftfreq(size, 1 / size))
    across = np.abs(np.fft.fftfreq(width, 1 / width))
    for middle in range(rows, size // 2, rows):
        ribs = (np.abs(down - middle) <= SPREAD)[:, None] & (across <= SIDEWAYS)
        beside = ((np.abs(down - middle) > SPREAD) & (np.abs(down - middle) <= 2 * SPREAD))[:, None] & (across <= SIDEWAYS)
        wave[ribs] *= np.minimum(1, np.median(loud[beside]) / np.maximum(loud[ribs], 1e-6))
    return np.fft.ifft2(wave).real


def main():
    options = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    options.add_argument('--scan', action='store_true')
    options.add_argument('--rows', type=int)
    options.add_argument('files', nargs='+')
    given = options.parse_args()
    if not given.scan and not given.rows:
        options.error('give --scan or --rows')
    for path in (found for pattern in given.files for found in sorted(glob.glob(pattern, recursive=True))):
        picture = np.asarray(Image.open(path).convert('RGB')).astype(float)
        if given.scan:
            for name, channel in (('down', picture[..., 1]), ('across', picture[..., 0].T)):
                strength = profile(channel)
                rows = int(strength[8:].argmax()) + 8
                if strength[rows] > LOUD:
                    print(f'{path} {name}: {rows} a tile, {strength[rows]:.1f} times')
            continue
        if path.endswith('-normal.webp'):
            x, y = (without_ribs(picture[..., i] / 127.5 - 1, given.rows) for i in (0, 1))
            normal = np.stack([x, y, np.sqrt(np.maximum(0.05, 1 - x * x - y * y))], -1)
            picture = (normal / np.linalg.norm(normal, axis=-1, keepdims=True) + 1) * 127.5
        else:
            picture = np.stack([without_ribs(picture[..., i], given.rows) for i in range(3)], -1)
        Image.fromarray(np.clip(picture.round(), 0, 255).astype('uint8')).save(path, quality=92, method=6)
        print('cleaned', path)


if __name__ == '__main__':
    main()
