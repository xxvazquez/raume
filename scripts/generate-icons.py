#!/usr/bin/env python3
"""Regenerate the PWA app icons and the favicon from logo.png.

    python3 scripts/generate-icons.py            # write into the repo
    python3 scripts/generate-icons.py /tmp/out   # write elsewhere to preview

logo.png is the master mark: Kitsune, raume's fox, a head folded from paper
in flat white and pale-blue planes (on a transparent canvas). Each output is
the mark cropped to its bounding box, padded to a square and centred
optically on an opaque --tile-blue (#7093be) tile at a per-target size. The
mark takes about 60% of the tile, as an iOS glyph icon does; maskable icons
sit smaller so it stays inside the 80% safe zone; the favicon fills more of
its tile so the fox still reads at 16px.

Requires Pillow + NumPy (dev-time only -- not part of the site).
"""
import sys
from PIL import Image
import numpy as np

SRC = "logo.png"
BG = (112, 147, 190)  # --tile-blue #7093be
ALPHA_FLOOR = 24  # ignore faint antialiased edge pixels when finding the mark's bounds

TARGETS = [
    # (path, pixel size, art size as a fraction of the tile)
    ("icons/icon-192.png", 192, 0.60),
    ("icons/icon-512.png", 512, 0.60),
    ("icons/icon-maskable-192.png", 192, 0.50),
    ("icons/icon-maskable-512.png", 512, 0.50),
    ("icons/apple-touch-icon.png", 180, 0.60),
    ("favicon.png", 48, 0.78),
]


def load_mark():
    """logo.png cropped to its bounding box and padded to a square, centred
    optically: halfway between the box's centre and the mark's centre of mass,
    so a top-heavy shape (the fox's ears) doesn't look like it floats high."""
    im = Image.open(SRC).convert("RGBA")
    alpha = np.array(im)[:, :, 3]
    ys, xs = np.where(alpha > ALPHA_FLOOR)
    im = im.crop((xs.min(), ys.min(), xs.max() + 1, ys.max() + 1))
    a = np.array(im)[:, :, 3].astype(float)
    w, h = im.size
    mass_x = (a.sum(0) * np.arange(w)).sum() / a.sum()
    mass_y = (a.sum(1) * np.arange(h)).sum() / a.sum()
    cx, cy = (w / 2 + mass_x) / 2, (h / 2 + mass_y) / 2
    half = int(np.ceil(max(cx, w - cx, cy, h - cy)))
    square = Image.new("RGBA", (2 * half, 2 * half), (0, 0, 0, 0))
    square.alpha_composite(im, (round(half - cx), round(half - cy)))
    return square


def build(mark, size, fraction):
    inner = round(size * fraction)
    scaled = mark.resize((inner, inner), Image.LANCZOS)
    tile = Image.new("RGBA", (size, size), BG + (255,))
    off = (size - inner) // 2
    tile.alpha_composite(scaled, (off, off))
    return tile.convert("RGB")


def main():
    out = (sys.argv[1] if len(sys.argv) > 1 else ".").rstrip("/")
    mark = load_mark()
    for path, size, fraction in TARGETS:
        build(mark, size, fraction).save(out + "/" + path, "PNG", optimize=True)
        print("wrote", out + "/" + path, (size, size))


if __name__ == "__main__":
    main()
