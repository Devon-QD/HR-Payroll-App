"""Compose round 4 before/after sheets.

    python3 scripts/record-v4/make-sheets.py <shots dir> <out dir>

Each sheet is a 2x2 grid: Before | After across, Trust Blue and Modern
Emerald down. Desktop shots are scaled to 50%, phone shots to 75%.
"""
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

shots, out = Path(sys.argv[1]), Path(sys.argv[2])
out.mkdir(parents=True, exist_ok=True)
THEMES = [("trust", "Trust Blue"), ("emerald", "Modern Emerald")]
BUILDS = [("before", "Before · v0.12.x"), ("after", "After · round 4")]
SCALE = {"desktop": 0.5, "phone": 0.75}
MAX_HEIGHT = {"desktop": 2600, "phone": 4200}  # source pixels kept per shot

try:
    font = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", 22)
except OSError:
    font = ImageFont.load_default()

keys = sorted({p.name.rsplit("-", 3)[0] for p in shots.glob("*.png")})
for key in keys:
    for vp in ("desktop", "phone"):
        cells = {}
        for theme, _ in THEMES:
            for build, _ in BUILDS:
                path = shots / f"{key}-{vp}-{theme}-{build}.png"
                if not path.exists():
                    continue
                img = Image.open(path).convert("RGB")
                img = img.crop((0, 0, img.width, min(img.height, MAX_HEIGHT[vp])))
                s = SCALE[vp]
                cells[(theme, build)] = img.resize((int(img.width * s), int(img.height * s)), Image.LANCZOS)
        if len(cells) < 4:
            continue
        cw = max(i.width for i in cells.values())
        rows = [max(cells[(t, b)].height for b, _ in BUILDS) for t, _ in THEMES]
        pad, head = 24, 40
        W = pad + 2 * (cw + pad)
        H = pad + sum(head + r + pad for r in rows)
        sheet = Image.new("RGB", (W, H), (255, 255, 255))
        draw = ImageDraw.Draw(sheet)
        y = pad
        for (theme, tname), rh in zip(THEMES, rows):
            for col, (build, bname) in enumerate(BUILDS):
                x = pad + col * (cw + pad)
                draw.text((x, y + 6), f"{bname} · {tname}", fill=(17, 24, 39), font=font)
                img = cells[(theme, build)]
                sheet.paste(img, (x, y + head))
                draw.rectangle([x - 1, y + head - 1, x + img.width, y + head + img.height], outline=(209, 213, 219))
            y += head + rh + pad
        target = out / f"{key}-{vp}.jpg"
        sheet.save(target, "JPEG", quality=80, optimize=True)
        print(target, sheet.size)
