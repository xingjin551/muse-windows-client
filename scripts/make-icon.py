#!/usr/bin/env python3
"""Generate the app icon (PNG + ICO) with Pillow.

Run by CI before packaging (the icon files are not pushed through the
GitHub connector), and safe to run locally on Linux, macOS, or Windows.
"""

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

# Letter M. Try a bold sans on each platform; the Windows CI runner has
# no DejaVu, and Pillow's bare default font is far too small at 512px,
# so fall back to load_default(size=...) (Pillow >= 10.1) last.
font = None
for candidate in (
    "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",  # Linux
    "C:\\Windows\\Fonts\\segoeuib.ttf",  # Windows: Segoe UI Bold
    "C:\\Windows\\Fonts\\arialbd.ttf",  # Windows: Arial Bold
    "/System/Library/Fonts/Supplemental/Arial Bold.ttf",  # macOS
):
    try:
        font = ImageFont.truetype(candidate, 300)
        break
    except OSError:
        continue
if font is None:
    font = ImageFont.load_default(size=300)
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
