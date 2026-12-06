"""Paint the meadow flower atlas: python scripts/generate-meadow-flower-atlas.py

Two sets of two species. Each species owns a 512x1024 column: a 256x1024 side
card (stem, leaves, head profile; the flower's top sits at v = 0.96) and, in the
top-right 256x256 cell, the head seen from above, which StylizedFlowerGeometry
lays horizontally on the stem. Per set: mask (alpha), zones (palette class:
R accent, G white, B yellow, black stem) and shade (value under the palette).
"""
import math
import random
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter
from scipy.ndimage import gaussian_filter

SS = 2  # supersampling
OUT = Path(__file__).resolve().parents[1] / 'public/assets/textures/meadow-flowers'
STEM, ACCENT, WHITE, YELLOW = (0, 0, 0), (255, 0, 0), (0, 255, 0), (0, 0, 255)


class Canvas:
    def __init__(self, width, height):
        size = (width * SS, height * SS)
        self.mask = Image.new('L', size, 0)
        self.zone = Image.new('RGB', size, 0)
        self.shade = Image.new('L', size, 0)
        self.draws = [ImageDraw.Draw(image) for image in (self.mask, self.zone, self.shade)]
        self.ox = self.column = 0

    def _fill(self, method, coords, cls, shade, **kw):
        for draw, fill in zip(self.draws, (255, cls, int(max(0, min(255, shade))))):
            getattr(draw, method)(coords, fill=fill, **kw)

    def _p(self, x, y):
        return ((x + self.ox + self.column) * SS, y * SS)

    def circle(self, x, y, r, cls, shade):
        (cx, cy), r = self._p(x, y), r * SS
        self._fill('ellipse', [cx - r, cy - r, cx + r, cy + r], cls, shade)

    def polygon(self, points, cls, shade):
        self._fill('polygon', [self._p(x, y) for x, y in points], cls, shade)

    def line(self, points, width, cls, shade):
        self._fill('line', [self._p(x, y) for x, y in points], cls, shade, width=max(1, round(width * SS)), joint='curve')
        for x, y in (points[0], points[-1]):
            self.circle(x, y, width / 2, cls, shade)


def bezier(p0, p1, p2, steps=40):
    return [((1 - t) ** 2 * p0[0] + 2 * (1 - t) * t * p1[0] + t * t * p2[0],
             (1 - t) ** 2 * p0[1] + 2 * (1 - t) * t * p1[1] + t * t * p2[1])
            for t in (i / steps for i in range(steps + 1))]


def stem(c, points, w0, w1):
    """Tapered stem, darker at the rim and lit along its middle."""
    n = len(points) - 1
    for core, shade in ((1.0, 95), (0.4, 170)):
        for i in range(n):
            width = (w0 + (w1 - w0) * i / n) * core
            c.line([points[i], points[i + 1]], width, STEM, shade + 30 * i / n)


def leaf_outline(base, angle, length, width, lobes=0, scale=1.0, steps=36):
    left, right = [], []
    ca, sa = math.cos(angle), math.sin(angle)
    for i in range(steps + 1):
        t = i / steps
        half = width * scale * math.sin(math.pi * min(1, t * 1.15)) ** 0.7 / 2
        if lobes:
            half *= 1 - 0.55 * abs(math.sin(lobes * math.pi * t))
        along = length * t
        for side, out in ((1, left), (-1, right)):
            out.append((base[0] + ca * along - sa * half * side, base[1] + sa * along + ca * half * side))
    return left + right[::-1]


def leaf(c, base, angle, length, width, lobes=0):
    c.polygon(leaf_outline(base, angle, length, width, lobes), STEM, 105)
    c.polygon(leaf_outline(base, angle, length * 0.92, width, lobes, 0.55), STEM, 150)
    tip = (base[0] + math.cos(angle) * length * 0.85, base[1] + math.sin(angle) * length * 0.85)
    c.line([base, tip], 1.4, STEM, 190)


def feathery_leaf(c, base, angle, length, rng):
    """A carrot-family frond: a rachis with fine leaflets either side."""
    ca, sa = math.cos(angle), math.sin(angle)
    tip = (base[0] + ca * length, base[1] + sa * length)
    c.line([base, tip], 2.2, STEM, 140)
    for i in range(1, 9):
        t = i / 9
        px, py = base[0] + ca * length * t, base[1] + sa * length * t
        for side in (-1, 1):
            a = angle + side * (0.9 + rng.uniform(-0.15, 0.15))
            l = length * 0.22 * (1 - t * 0.6)
            c.line([(px, py), (px + math.cos(a) * l, py + math.sin(a) * l)], 2.4, STEM, 120 + rng.uniform(0, 50))


def main_stem(c, rng, top=(128, 44), sway=10):
    bottom = (128 + rng.uniform(-sway, sway), 1024)
    mid = (128 + rng.uniform(-sway, sway) * 1.6, 560)
    points = bezier(bottom, mid, top, 90)
    stem(c, points, 9, 5)
    return points


def floret_cluster(c, x, y, radius, count, r0, r1, cls, rng, lo=150, hi=250):
    for _ in range(count):
        a, d = rng.uniform(0, math.tau), radius * math.sqrt(rng.random())
        r = rng.uniform(r0, r1)
        c.circle(x + math.cos(a) * d, y + math.sin(a) * d, r, cls, lo + rng.uniform(-15, 15))
        c.circle(x + math.cos(a) * d - r * 0.25, y + math.sin(a) * d - r * 0.25, r * 0.55, cls, hi + rng.uniform(-10, 5))


# --- species: each paints its side card (x 0..256) and top view (x 256..512, y 0..256)

def umbel(c, rng):
    points = main_stem(c, rng, top=(128, 118))
    for y, a in ((900, -2.3), (780, -0.75), (650, -2.45)):
        feathery_leaf(c, (points[int((1024 - y) / 1024 * 90)][0], y), a, rng.uniform(80, 110), rng)
    hub = (128, 118)
    for i in range(13):
        dx = (i / 12 - 0.5) * 176 + rng.uniform(-4, 4)
        end = (128 + dx, 52 + (dx / 88) ** 2 * 12 + rng.uniform(-3, 3))
        c.line([hub, end], 1.8, STEM, 135)
    for i in range(13):
        dx = (i / 12 - 0.5) * 176
        floret_cluster(c, 128 + dx, 46 + (dx / 88) ** 2 * 12, 9, 12, 2.6, 4, WHITE, rng)
    c.ox = 256
    rings = [(0, 1), (40, 6), (80, 11)]
    for radius, count in rings:
        offset = rng.uniform(0, math.tau)
        for k in range(count):
            a = offset + k * math.tau / count + rng.uniform(-0.1, 0.1)
            x, y = 128 + math.cos(a) * radius, 128 + math.sin(a) * radius
            c.line([(128, 128), (x, y)], 1.5, STEM, 110)
            floret_cluster(c, x, y, 17 if radius else 15, 26, 3, 4.6, WHITE, rng, 155 - radius * 0.3, 252)
    c.ox = 0


def daisy(c, rng):
    points = main_stem(c, rng, top=(128, 50))
    for y in (960, 935, 910):
        a = rng.choice((-2.6, -0.55)) + rng.uniform(-0.2, 0.2)
        leaf(c, (points[int((1024 - y) / 1024 * 90)][0], y), a, rng.uniform(70, 95), 22, lobes=4)
    for y in (760, 600, 430):
        a = rng.choice((-2.4, -0.75)) + rng.uniform(-0.15, 0.15)
        leaf(c, (points[int((1024 - y) / 1024 * 90)][0], y), a, rng.uniform(32, 46), 11, lobes=3)
    for i in range(14):  # petal fan, seen edge on
        side = -1 if i % 2 else 1
        reach = 20 + (i // 2) * 9
        tip = (128 + side * reach, 52 + (reach / 80) ** 2 * 10)
        c.line([(128, 48), tip], 5, WHITE, 205 + rng.uniform(-25, 30))
    c.polygon([(108, 50), (112, 38), (128, 32), (144, 38), (148, 50)], YELLOW, 175)
    c.polygon([(116, 44), (128, 36), (140, 44)], YELLOW, 230)
    c.ox = 256
    count, offset = 22, rng.uniform(0, math.tau)
    for k in range(count):
        a = offset + k * math.tau / count + rng.uniform(-0.06, 0.06)
        length = rng.uniform(62, 76)
        c.polygon(leaf_outline((128, 128), a, length, 14), WHITE, 175 + rng.uniform(-15, 15))
        c.polygon(leaf_outline((128 + math.cos(a) * 14, 128 + math.sin(a) * 14), a, length - 18, 14, scale=0.55),
                  WHITE, 238 + rng.uniform(-12, 12))
    for r, s in ((21, 120), (18, 165), (13, 205), (7, 240)):
        c.circle(128, 128, r, YELLOW, s)
    for _ in range(40):
        a, d = rng.uniform(0, math.tau), 18 * math.sqrt(rng.random())
        c.circle(128 + math.cos(a) * d, 128 + math.sin(a) * d, 1.4, YELLOW, 125)
    c.ox = 0


def knapweed(c, rng):
    points = main_stem(c, rng, top=(128, 100))
    for y in (920, 820, 700, 560, 420):
        a = rng.choice((-2.2, -0.95)) + rng.uniform(-0.2, 0.2)
        leaf(c, (points[int((1024 - y) / 1024 * 90)][0], y), a, rng.uniform(55, 85), 13)
    c.polygon([(110, 104), (106, 84), (114, 66), (128, 60), (142, 66), (150, 84), (146, 104), (128, 112)], STEM, 70)
    for row, y in enumerate(range(68, 106, 9)):
        for x in range(112 + (row % 2) * 5, 146, 10):
            c.circle(x, y, 3.6, STEM, 125)
    for _ in range(70):  # the tuft, fanning up and out
        a = -math.pi / 2 + rng.uniform(-1.25, 1.25)
        length = rng.uniform(22, 36)
        x0 = 128 + rng.uniform(-14, 14)
        c.line([(x0, 66), (x0 + math.cos(a) * length, 66 + math.sin(a) * length * 0.8)], 2.2, ACCENT, 170 + rng.uniform(-35, 70))
    c.ox = 256
    for _ in range(20):  # ragged outer florets
        a = rng.uniform(0, math.tau)
        root = (128 + math.cos(a) * 18, 128 + math.sin(a) * 18)
        length = rng.uniform(34, 46)
        for f in range(4):
            fa = a + (f - 1.5) * 0.12
            c.line([root, (root[0] + math.cos(fa) * length, root[1] + math.sin(fa) * length)], 2.6, ACCENT, 165 + rng.uniform(-30, 60))
    floret_cluster(c, 128, 128, 26, 110, 2.2, 3.4, ACCENT, rng, 115, 200)
    c.ox = 0


def buttercup(c, rng):
    points = main_stem(c, rng, top=(128, 64))
    for y in (980, 965, 950):
        a = rng.uniform(-2.9, -0.3)
        base = (points[int((1024 - y) / 1024 * 90)][0], y)
        for lobe in (-0.5, 0, 0.5):
            leaf(c, base, a + lobe, rng.uniform(42, 58), 24, lobes=2)
    branch = points[int(0.62 * 90)]
    stem(c, bezier(branch, (branch[0] + 40, branch[1] - 60), (196, 250)), 4, 3)
    c.circle(196, 246, 7, STEM, 120)
    c.circle(195, 243, 3.5, STEM, 175)
    for a, w in ((-0.35, 30), (0.35, 30), (0, 34)):  # cupped petals
        x = 128 + a * 60
        c.polygon(leaf_outline((128, 66), -math.pi / 2 + a * 1.6, w, 26), YELLOW, 150 + abs(a) * 120)
    c.polygon(leaf_outline((128, 64), -math.pi / 2, 22, 18, scale=0.5), YELLOW, 240)
    c.ox = 256
    offset = rng.uniform(0, math.tau)
    for k in range(5):
        a = offset + k * math.tau / 5
        c.polygon(leaf_outline((128, 128), a, 50, 54), YELLOW, 150)
        c.polygon(leaf_outline((128 + math.cos(a) * 6, 128 + math.sin(a) * 6), a, 42, 54, scale=0.62), YELLOW, 215)
        c.circle(128 + math.cos(a + 0.25) * 28, 128 + math.sin(a + 0.25) * 28, 5, YELLOW, 255)
    c.circle(128, 128, 11, STEM, 150)
    for k in range(18):
        a = k * math.tau / 18
        c.circle(128 + math.cos(a) * 12, 128 + math.sin(a) * 12, 2.2, YELLOW, 120)
    c.ox = 0


def finish(canvas):
    """Downsample and pull zone/shade under the transparent fringe so mips do not darken edges."""
    size = (canvas.mask.width // SS, canvas.mask.height // SS)
    mask = np.asarray(canvas.mask.resize(size, Image.LANCZOS), np.float32) / 255
    alpha = np.asarray(canvas.mask.resize(size, Image.BOX), np.float32)[..., None] / 255
    zone = np.asarray(canvas.zone.resize(size, Image.BOX), np.float32) / 255
    shade = np.asarray(canvas.shade.resize(size, Image.BOX), np.float32)[..., None] / 255
    noise = np.asarray(Image.effect_noise(size, 24).filter(ImageFilter.GaussianBlur(0.8)), np.float32)[..., None] / 255
    shade = shade + (noise - 0.5) * 0.12 * alpha
    zone, shade = zone / np.maximum(alpha, 1e-3), shade / np.maximum(alpha, 1e-3)
    inside = np.concatenate([zone, shade], -1)
    out = inside.copy()
    for radius in (16, 6, 2):  # coarse to fine, so the nearest colour wins
        blur = lambda a: gaussian_filter(a, radius)
        weight = blur(alpha[..., 0])[..., None]
        fill = np.stack([blur(ch) for ch in np.moveaxis(inside * alpha, -1, 0)], -1) / np.maximum(weight, 1e-6)
        out = np.where(weight > 1e-3, fill, out)
    out = np.where(alpha > 0.02, inside, out)
    to8 = lambda a: np.clip(a * 255 + 0.5, 0, 255).astype(np.uint8)
    return (Image.fromarray(to8(mask), 'L'), Image.fromarray(to8(out[..., :3]), 'RGB'),
            Image.fromarray(to8(out[..., 3]), 'L'))


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    rng = random.Random(1723)
    for name, species in (('setA', (umbel, daisy)), ('setB', (knapweed, buttercup))):
        canvas = Canvas(1024, 1024)
        for column, paint in enumerate(species):
            canvas.ox, canvas.column = 0, column * 512
            paint(canvas, rng)
        for suffix, image in zip(('mask', 'zones', 'shade'), finish(canvas)):
            image.save(OUT / f'{name}-{suffix}.png', optimize=True)


if __name__ == '__main__':
    main()
