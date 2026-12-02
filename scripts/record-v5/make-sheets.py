"""Compose round 5 before/after sheets (area colours + high resolution).

    python3 scripts/record-v5/make-sheets.py <shots dir> <out dir>

One sheet per page and width: a 2x2 grid, Before | After across, Trust Blue
and Warm Terracotta down. 1440 shots at 50%, 2560 at 30%, 3840 at 20%; each
shot is cropped to 1.3x the viewport height.
"""
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

shots, out = Path(sys.argv[1]), Path(sys.argv[2])
out.mkdir(parents=True, exist_ok=True)
THEMES = [("trust", "Trust Blue"), ("terracotta", "Warm Terracotta")]
BUILDS = [("before", "Before · v0.14.0"), ("after", "After · round 5")]
WIDTHS = {"1440": (0.5, 900), "2560": (0.3, 1440), "3840": (0.2, 2160)}

try:
    font = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", 22)
except OSError:
    font = ImageFont.load_default()

keys = sorted({p.name.split("-1440-")[0] for p in shots.glob("*-1440-*.png")})
for key in keys:
    for width, (scale, vh) in WIDTHS.items():
        cells = {}
        for theme, _ in THEMES:
            for build, _ in BUILDS:
                path = shots / f"{key}-{width}-{theme}-{build}.png"
                if not path.exists():
                    continue
                img = Image.open(path).convert("RGB")
                img = img.crop((0, 0, img.width, min(img.height, int(vh * 1.3))))
                cells[(theme, build)] = img.resize(
                    (int(img.width * scale), int(img.height * scale)), Image.LANCZOS
                )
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
                draw.text((x, y + 6), f"{bname} · {tname} · {width}px", fill=(17, 24, 39), font=font)
                img = cells[(theme, build)]
                sheet.paste(img, (x, y + head))
                draw.rectangle(
                    [x - 1, y + head - 1, x + img.width, y + head + img.height],
                    outline=(209, 213, 219),
                )
            y += head + rh + pad
        target = out / f"{key}-{width}.jpg"
        sheet.save(target, "JPEG", quality=80, optimize=True)
        print(target, sheet.size)
