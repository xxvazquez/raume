#!/usr/bin/env python3
"""Draw the visual guide's pictures (docs/guide/*.webp).

Each one comes from plain phone screenshots in docs/guide/screens/: cropped,
numbered where the guide explains the parts, or set side by side. After a
screen changes, save a new screenshot under the same name, check its numbers
below still sit on the right things, and run this again (needs Pillow).

Positions are on a screen 250 units wide, whatever the screenshot's size.
"""
import os
from PIL import Image, ImageDraw, ImageFont

HERE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "docs", "guide")
DENIM, SAND, SAGE, LILAC = "#4a5a82", "#835a3d", "#555e3e", "#63558a"

# picture: (screen, top, bottom, colour, [number positions])
NUMBERED = {
    "vocabulary": ("vocabulary", 0, 541, DENIM, [(120, 59), (187, 43), (240, 43), (118, 113), (118, 175), (205, 199)]),
    "table": ("table", 0, 400, DENIM, [(156, 17), (240, 11), (150, 48), (240, 60), (10, 145), (107, 208)]),
    "kanji": ("kanji", 75, 534, SAND, [(216, 98), (150, 137), (206, 206), (204, 320), (204, 350)]),
    "journal": ("journal", 0, 541, SAGE, [(179, 57), (208, 57), (178, 168), (163, 190), (166, 443), (194, 476)]),
    "dashboard": ("dashboard", 0, 435, LILAC, [(92, 82), (238, 76), (228, 127), (92, 206), (86, 313), (130, 362)]),
    "answer": ("review-answer", 0, 235, LILAC, [(74, 84), (40, 128), (60, 162), (232, 181)]),
}
# picture: [(screen, top, bottom)], set side by side
ROWS = {
    "sections": [("vocabulary", 0, 330), ("kanji-table", 0, 330), ("journal", 0, 330), ("dashboard", 0, 330)],
    "review-or-quiz": [("review-answer", 0, 235), ("quiz-answer", 0, 290)],
    "cards": [("card-typed", 36, 160), ("card-kanji-reading", 36, 205), ("card-written", 36, 395),
              ("card-sentence", 36, 345), ("card-sound", 36, 205)],
    "games": [("crossword", 0, 541), ("word-search", 0, 541), ("match", 0, 360), ("listening", 0, 250)],
}


def crop(screen, top, bottom, width):
    im = Image.open(os.path.join(HERE, "screens", screen + ".webp")).convert("RGB")
    unit = im.width / 250
    im = im.crop((0, round(top * unit), im.width, min(im.height, round(bottom * unit))))
    im = im.resize((width, round(im.height * width / im.width)), Image.LANCZOS).convert("RGBA")
    # Rounded corners and a hairline, so a pale screen stands off a white page.
    big = Image.new("L", (im.width * 4, im.height * 4))
    r = round(width * .06) * 4
    ImageDraw.Draw(big).rounded_rectangle((0, 0, big.width - 1, big.height - 1), r, fill=255)
    im.putalpha(big.resize(im.size, Image.LANCZOS))
    ImageDraw.Draw(im).rounded_rectangle((0, 0, im.width - 1, im.height - 1), r // 4, outline="#cbcbd8", width=2)
    return im


def number(im, x, y, n, colour):
    size = 48
    dot = Image.new("RGBA", (size * 4, size * 4))
    d = ImageDraw.Draw(dot)
    d.ellipse((0, 0, size * 4 - 1, size * 4 - 1), fill="white")
    d.ellipse((14, 14, size * 4 - 15, size * 4 - 15), fill=colour)
    d.text((size * 2, size * 2), str(n), fill="white", anchor="mm", font=ImageFont.load_default(112))
    dot = dot.resize((size, size), Image.LANCZOS)
    im.alpha_composite(dot, (max(0, min(im.width - size, round(x - size / 2))), max(0, round(y - size / 2))))


def save(im, name):
    im.save(os.path.join(HERE, name + ".webp"), quality=86)


for name, (screen, top, bottom, colour, spots) in NUMBERED.items():
    im = crop(screen, top, bottom, 560)
    for i, (x, y) in enumerate(spots):
        number(im, x * 560 / 250, (y - top) * 560 / 250, i + 1, colour)
    save(im, name)

for name, screens in ROWS.items():
    ims = [crop(s, a, b, 400) for s, a, b in screens]
    row = Image.new("RGBA", (424 * len(ims) - 24, max(i.height for i in ims)))
    for i, im in enumerate(ims):
        row.paste(im, (424 * i, 0))
    save(row, name)
