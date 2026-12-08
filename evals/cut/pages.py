"""Turns a paper into the page images the cutting test sends to the model.

The product will do this in the browser: a PDF is drawn one page per image,
a photo is used as it is. This script does the same on this machine so that
cutting can be measured before any of that interface exists
(docs/milestones.md, step two).

For each page it writes two images:

  page-NN.jpg    the page as the student brought it
  ruled-NN.jpg   the same page with a ruler: a strip on the left numbered
                 from 0 at the top to 100 at the bottom, and a faint line
                 across the page at every fifth mark

The model is shown the ruled pages and says where a question starts and ends
in ruler marks. Asked for positions on a bare page, a model has to estimate
them; with a ruler it reads them off, the same way the working page prints a
number beside every line (docs/decisions.md, "给伴侣看一页").

Run it once per paper. The source is a PDF, or a folder of photos which are
taken in name order:

    uv run --no-project --with pypdfium2 --with pillow python -I evals/cut/pages.py \
        <paper.pdf or folder of photos> evals/data/cut/<short-name>

The output goes under evals/data/, which stays on this machine.
"""

import json
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont, ImageOps

# The longest side of a page, the same as a page of working
# (docs/decisions.md, "一页出成一张图，长边最多 1600 像素").
MAX_SIDE = 1600
STRIP = 60
LINE = (224, 170, 214)
INK = (150, 30, 120)
PHOTO_TYPES = {".jpg", ".jpeg", ".png", ".webp"}


def fit(image: Image.Image) -> Image.Image:
    image = image.convert("RGB")
    scale = min(1.0, MAX_SIDE / max(image.size))
    if scale < 1.0:
        image = image.resize((round(image.width * scale), round(image.height * scale)), Image.LANCZOS)
    return image


def pages_of(source: Path) -> list[Image.Image]:
    if source.is_dir():
        files = sorted(path for path in source.iterdir() if path.suffix.lower() in PHOTO_TYPES)
        # A phone stores which way up the photo is as a hidden detail; apply it.
        return [fit(ImageOps.exif_transpose(Image.open(path))) for path in files]
    import pypdfium2

    document = pypdfium2.PdfDocument(str(source))
    pages = []
    for page in document:
        width, height = page.get_size()
        pages.append(fit(page.render(scale=MAX_SIDE / max(width, height)).to_pil()))
    return pages


def ruled(page: Image.Image) -> Image.Image:
    sheet = Image.new("RGB", (page.width + STRIP, page.height), "white")
    sheet.paste(page, (STRIP, 0))
    draw = ImageDraw.Draw(sheet)
    font = ImageFont.load_default(size=20)
    for mark in range(0, 101):
        y = min(page.height - 1, round(mark / 100 * page.height))
        if mark % 5 == 0:
            draw.line([(STRIP - 14, y), (sheet.width, y)], fill=LINE, width=1)
            label = str(mark)
            box = draw.textbbox((0, 0), label, font=font)
            text_height = box[3] - box[1]
            # The label sits on its line, pulled inside the page at the two ends.
            top = min(max(y - text_height // 2 - box[1], 0), page.height - text_height - box[1] - 2)
            draw.text((4, top), label, fill=INK, font=font)
        else:
            draw.line([(STRIP - 6, y), (STRIP, y)], fill=LINE, width=1)
    return sheet


def main() -> None:
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    source, out = Path(sys.argv[1]), Path(sys.argv[2])
    out.mkdir(parents=True, exist_ok=True)
    listed = []
    for number, page in enumerate(pages_of(source), start=1):
        name = f"page-{number:02d}.jpg"
        ruled_name = f"ruled-{number:02d}.jpg"
        page.save(out / name, quality=88)
        ruled(page).save(out / ruled_name, quality=88)
        listed.append({"page": number, "file": name, "ruled": ruled_name, "width": page.width, "height": page.height})
    (out / "pages.json").write_text(json.dumps({"pages": listed}, indent=2) + "\n")
    print(f"{len(listed)} pages in {out}")


main()
