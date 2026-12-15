"""Makes the copy of a photographed page of working that the companion is shown.

The website does this in the browser (web/src/bring/ruler.ts, `ruledOutside`):
the photo, no larger than 1600 pixels on its long side, with a ruler beside
its left edge numbered 0 at the top to 100 at the bottom, and one above its
top edge numbered 0 at the left to 100 at the right. The companion says where
a thing is in those marks (companion/instructions.md).

The rulers lie outside the photo. Lines drawn across the handwriting, as the
ruler for cutting a paper has them, changed how the companion read it
(PROGRESS.md, W1). The sizes and colours here are the ones that was measured
with; change this file and the browser's together.

For each image it writes `<name>-ruled.jpg` beside it, which is what
evals/run.ts sends for an item whose source is a photo:

    uv run --no-project --with pillow python -I evals/photos/rule.py <image>...

The images are under evals/data/, which stays on this machine.
"""

import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont, ImageOps

MAX_SIDE = 1600
# Room for the ruler beside the left edge, and for the one above the top edge.
STRIP = 60
TOP = 34
FAINT = (224, 170, 214)
INK = (150, 30, 120)
LABEL_PX = 20


def font():
    for name in ("/System/Library/Fonts/Helvetica.ttc", "/System/Library/Fonts/Supplemental/Arial.ttf", "DejaVuSans.ttf"):
        try:
            return ImageFont.truetype(name, LABEL_PX)
        except OSError:
            continue
    return ImageFont.load_default()


def ruled(page: Image.Image) -> Image.Image:
    sheet = Image.new("RGB", (page.width + STRIP, page.height + TOP), "white")
    sheet.paste(page, (STRIP, TOP))
    draw = ImageDraw.Draw(sheet)
    label = font()
    for mark in range(101):
        fifth = mark % 5 == 0
        y = TOP + min(page.height - 1, round(mark / 100 * page.height))
        draw.line([(STRIP - (14 if fifth else 6), y), (STRIP, y)], fill=INK if fifth else FAINT, width=1)
        if fifth:
            # The number sits on its tick, pulled inside the strip at the two ends.
            middle = min(max(y, TOP + LABEL_PX // 2 + 1), sheet.height - LABEL_PX // 2 - 1)
            draw.text((4, middle), str(mark), fill=INK, font=label, anchor="lm")
        x = STRIP + min(page.width - 1, round(mark / 100 * page.width))
        draw.line([(x, TOP - (10 if fifth else 5)), (x, TOP)], fill=INK if fifth else FAINT, width=1)
        if fifth:
            centre = min(max(x, STRIP + 14), sheet.width - 16)
            draw.text((centre, 12), str(mark), fill=INK, font=label, anchor="mm")
    return sheet


def main() -> None:
    if len(sys.argv) < 2:
        raise SystemExit(__doc__)
    for source in sys.argv[1:]:
        path = Path(source)
        # A phone stores which way up the photo is as a hidden detail; apply it.
        page = ImageOps.exif_transpose(Image.open(path)).convert("RGB")
        scale = min(1.0, MAX_SIDE / max(page.size))
        if scale < 1.0:
            page = page.resize((round(page.width * scale), round(page.height * scale)), Image.LANCZOS)
        out = path.with_name(f"{path.stem}-ruled.jpg")
        ruled(page).save(out, quality=88)
        print(out.name, f"{page.width}x{page.height}")


main()
