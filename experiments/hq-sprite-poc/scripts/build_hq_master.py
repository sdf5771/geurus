#!/usr/bin/env python3
"""Reconstruct an isolated, deterministic 48x52 pixel master from the approved identity image."""
from __future__ import annotations

from collections import Counter
from pathlib import Path
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / 'reference' / 'geuru-canonical-idle-v1.png'
OUT = ROOT / 'master'
W, H = 48, 52
PALETTE = {
    'G': '#e6a536', 'D': '#c98a22', 'H': '#ffd770',
    'L': '#6fcf7c', 'l': '#3f9550',
    'E': '#10182b', 'W': '#f4ecd2', 'k': '#ff9b6b',
    'b': '#8a5a1e', 'm': '#7a4412',
    'goldMidLight': '#f2bd50', 'goldDeep': '#a96f1c',
    'leafLight': '#9bde85', 'leafDeep': '#2e7542',
}
RGB = {k: tuple(bytes.fromhex(v[1:])) for k, v in PALETTE.items()}


def nearest(rgb: tuple[int, int, int], keys: tuple[str, ...]) -> str:
    return min(keys, key=lambda k: sum((rgb[c] - RGB[k][c]) ** 2 for c in range(3)))


def build() -> Image.Image:
    source = Image.open(SOURCE).convert('RGBA')
    # The canonical art has antialiased source edges. Area sampling is used only
    # to infer each target cell's shape/color; target pixels are always opaque.
    crop = source.crop((179, 85, 1029, 1223)).resize((39, 45), Image.Resampling.BOX)
    out = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    for cy in range(45):
        for cx in range(39):
            r, g, b, a = crop.getpixel((cx, cy))
            if a < 120:
                continue
            x, y = cx + 5, cy + 4
            if y <= 18:
                keys = ('L', 'l', 'leafLight', 'leafDeep')
            elif y >= 44:
                keys = ('b', 'm', 'D', 'goldDeep')
            else:
                keys = ('G', 'D', 'H', 'goldMidLight', 'goldDeep', 'L', 'l', 'leafDeep', 'E', 'W', 'k', 'b', 'm')
            key = nearest((r, g, b), keys)
            out.putpixel((x, y), (*RGB[key], 255))
    # Resolve tiny sampled color intrusions and redraw facial features on the
    # logical grid. The approved reference has two broad square eyes, cream
    # top-left glints, square cheeks and a short, single-color mouth.
    for y in range(4, 13):
        for x in range(W):
            if out.getpixel((x, y))[:3] == RGB['leafDeep']:
                out.putpixel((x, y), (*RGB['l'], 255))
    draw = ImageDraw.Draw(out)
    draw.rectangle((15, 27, 21, 31), fill=(*RGB['G'], 255))
    draw.rectangle((27, 27, 33, 31), fill=(*RGB['G'], 255))
    draw.rectangle((16, 27, 20, 31), fill=(*RGB['E'], 255))
    draw.rectangle((28, 27, 32, 31), fill=(*RGB['E'], 255))
    draw.rectangle((16, 28, 17, 29), fill=(*RGB['W'], 255))
    draw.rectangle((28, 28, 29, 29), fill=(*RGB['W'], 255))
    draw.rectangle((10, 31, 12, 32), fill=(*RGB['k'], 255))
    draw.rectangle((36, 31, 38, 32), fill=(*RGB['k'], 255))
    draw.rectangle((22, 33, 25, 33), fill=(*RGB['m'], 255))
    aligned = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    aligned.paste(out, (0, -1))
    return aligned


if __name__ == '__main__':
    OUT.mkdir(exist_ok=True)
    master = build()
    master.save(OUT / 'neutral-48x52.png')
    master.resize((192, 208), Image.Resampling.NEAREST).save(OUT / 'neutral-192x208.png')
    print('bbox', master.getchannel('A').getbbox())
    print(Counter(p for p in master.get_flattened_data() if p[3]))
