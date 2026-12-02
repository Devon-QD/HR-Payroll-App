"""Account card / menu sheets for round 5.

    python3 scripts/record-v5/make-account-sheets.py <shots dir> <out dir>

One sheet per width: rows Trust Blue / Warm Terracotta; columns Before
closed, Before open, After closed, After open. Crops of the lower-left
corner (sidebar foot + menu), 1440 at 60%, 2560 at 40%.
"""
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

shots, out = Path(sys.argv[1]), Path(sys.argv[2])
THEMES = [("trust", "Trust Blue"), ("terracotta", "Warm Terracotta")]
COLS = [("before", "closed"), ("before", "open"), ("after", "closed"), ("after", "open")]
SCALE = {"1440": 0.6, "2560": 0.4}
try:
    font = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", 18)
except OSError:
    font = ImageFont.load_default()

for width, scale in SCALE.items():
    cells = {}
    for theme, _ in THEMES:
        for build, state in COLS:
            img = Image.open(shots / f"08-account-{width}-{theme}-{state}-{build}.png").convert("RGB")
            cells[(theme, build, state)] = img.resize((int(img.width * scale), int(img.height * scale)), Image.LANCZOS)
    cw = max(i.width for i in cells.values())
    ch = max(i.height for i in cells.values())
    pad, head = 20, 34
    W = pad + len(COLS) * (cw + pad)
    H = pad + len(THEMES) * (head + ch + pad)
    sheet = Image.new("RGB", (W, H), (255, 255, 255))
    draw = ImageDraw.Draw(sheet)
    for r, (theme, tname) in enumerate(THEMES):
        y = pad + r * (head + ch + pad)
        for c, (build, state) in enumerate(COLS):
            x = pad + c * (cw + pad)
            label = f"{'Before' if build == 'before' else 'After'} · {state} · {tname} · {width}px"
            draw.text((x, y + 6), label, fill=(17, 24, 39), font=font)
            img = cells[(theme, build, state)]
            sheet.paste(img, (x, y + head))
            draw.rectangle([x - 1, y + head - 1, x + img.width, y + head + img.height], outline=(209, 213, 219))
    target = out / f"08-account-menu-{width}.jpg"
    sheet.save(target, "JPEG", quality=82, optimize=True)
    print(target, sheet.size)
