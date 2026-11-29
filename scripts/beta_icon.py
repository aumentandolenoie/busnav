#!/usr/bin/env python3
"""Mark every icon of an .appiconset with an orange "BETA" band (LineaPilot Beta)."""
import pathlib
import sys

from PIL import Image, ImageDraw, ImageFont


def mark(path):
    img = Image.open(path).convert('RGBA')
    w, h = img.size
    band = Image.new('RGBA', img.size, (0, 0, 0, 0))
    draw = ImageDraw.Draw(band)
    top = int(h * 0.70)
    draw.rectangle([0, top, w, h], fill=(255, 140, 0, 255))
    size = max(6, int(h * 0.20))
    font = None
    for name in ('/System/Library/Fonts/Supplemental/Arial Bold.ttf', '/System/Library/Fonts/Helvetica.ttc',
                 '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'):
        try:
            font = ImageFont.truetype(name, size)
            break
        except OSError:
            continue
    font = font or ImageFont.load_default()
    text = 'BETA'
    box = draw.textbbox((0, 0), text, font=font)
    tx, ty = (w - (box[2] - box[0])) / 2 - box[0], top + (h - top - (box[3] - box[1])) / 2 - box[1]
    draw.text((tx, ty), text, font=font, fill=(20, 20, 20, 255))
    out = Image.alpha_composite(img, band).convert('RGB')
    out.save(path)


folder = pathlib.Path(sys.argv[1])
icons = sorted(folder.glob('*.png'))
assert icons, f'no icons in {folder}'
for p in icons:
    mark(p)
print(f'{len(icons)} icone marcate BETA')
