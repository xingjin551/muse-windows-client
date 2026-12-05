#!/usr/bin/env python3
"""Generate the app icon (PNG + ICO) with Pillow. Run once; outputs are committed."""

from PIL import Image, ImageDraw, ImageFont
from pathlib import Path

OUT = Path(__file__).resolve().parent.parent / "assets"
OUT.mkdir(parents=True, exist_ok=True)

SIZE = 512
img = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
draw = ImageDraw.Draw(img)

# Rounded-square tile in deep indigo with a subtle lighter top edge.
draw.rounded_rectangle([8, 8, SIZE - 8, SIZE - 8], radius=96, fill=(43, 45, 123, 255))
draw.rounded_rectangle([8, 8, SIZE - 8, SIZE // 2], radius=96, fill=(58, 61, 155, 255))
draw.rectangle([8, SIZE // 2 - 40, SIZE - 8, SIZE // 2], fill=(58, 61, 155, 255))

# Letter M.
try:
    font = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", 300)
except OSError:
    font = ImageFont.load_default()
text = "M"
bbox = draw.textbbox((0, 0), text, font=font)
x = (SIZE - (bbox[2] - bbox[0])) / 2 - bbox[0]
y = (SIZE - (bbox[3] - bbox[1])) / 2 - bbox[1]
draw.text((x, y), text, font=font, fill=(255, 255, 255, 255))

img.save(OUT / "icon.png")
img.save(
    OUT / "icon.ico",
    sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)],
)
print("Wrote", OUT / "icon.png", "and", OUT / "icon.ico")
