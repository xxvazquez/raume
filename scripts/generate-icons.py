#!/usr/bin/env python3
"""Regenerate the PWA app icons and the favicon from logo.png.

    python3 scripts/generate-icons.py            # write into the repo
    python3 scripts/generate-icons.py /tmp/out   # write elsewhere to preview

logo.png is the master icon: raume's zebra and shiba cheek to cheek under
Mount Fuji, a full-bleed 1024px square that already carries its own blue
ground. Each output is that square scaled to the target size and reduced
to a 256-colour palette (no dither), which halves the files with no visible
change; iOS rounds the corners itself.

Requires Pillow (dev-time only -- not part of the site).
"""
import sys
from PIL import Image

SRC = "logo.png"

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
