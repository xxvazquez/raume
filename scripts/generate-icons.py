#!/usr/bin/env python3
"""Regenerate the PWA app icons and the favicon from brand/logo.png.

    python3 scripts/generate-icons.py            # write into the repo
    python3 scripts/generate-icons.py /tmp/out   # write elsewhere to preview

brand/logo.png is the master icon: the raume mark (Fuji, the sun, a cloud and a
wave; brand/light/raume-mark-1024.png) on a white full-bleed 1024px
square. Each output is that square scaled to the target size and reduced
to a 256-colour palette (no dither), which halves the files with no visible
change; iOS rounds the corners itself.

Requires Pillow (dev-time only -- not part of the site).
"""
import sys
from PIL import Image

SRC = "brand/logo.png"

TARGETS = [
    # (path, pixel size)
    ("icons/icon-192.png", 192),
    ("icons/icon-512.png", 512),
    ("icons/icon-maskable-192.png", 192),
    ("icons/icon-maskable-512.png", 512),
    ("icons/apple-touch-icon.png", 180),
    ("favicon.png", 48),
]


def main():
    out = (sys.argv[1] if len(sys.argv) > 1 else ".").rstrip("/")
    art = Image.open(SRC).convert("RGB")
    for path, size in TARGETS:
        icon = art.resize((size, size), Image.LANCZOS)
        icon = icon.quantize(256, method=Image.MEDIANCUT, dither=Image.Dither.NONE)
        icon.save(out + "/" + path, "PNG", optimize=True)
        print("wrote", out + "/" + path, (size, size))


if __name__ == "__main__":
    main()
