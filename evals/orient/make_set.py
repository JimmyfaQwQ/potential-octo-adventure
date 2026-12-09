"""Builds the test set for finding which way up a page is.

A page a student brings can arrive on its side or upside down: a phone lying
flat cannot tell which way it is held, and a scanner takes a sheet however it
is fed. Cutting a paper into questions needs every page upright first
(docs/milestones.md, step two).

This takes pages that are known to be upright and writes each one turned
four ways, so that whatever is asked which way up a page is can be checked
against the answer.

    uv run --no-project --with pillow python -I evals/orient/make_set.py \
        evals/data/orient <folder of upright pages> [more folders]

Each folder holds page images (jpg or png). The output, under evals/data/,
stays on this machine:

    <set>/<source>-<page>-<turn>.jpg    turn is 0, 90, 180 or 270, clockwise
    <set>/small/<the same name>         the same image, 512 on its longest side
    <set>/truth.json                    file name -> turn

The small copies are for asking a model: which way up a page is can be seen
at a glance, and a small image costs a fraction of a full page.
"""

import json
import sys
from pathlib import Path

from PIL import Image, ImageOps

# The longest side of a page as the product sends it (web/src/bring/pages.ts).
MAX_SIDE = 1600
SMALL_SIDE = 512
TURNS = (0, 90, 180, 270)


def main() -> None:
    if len(sys.argv) < 3:
        sys.exit(__doc__)
    out = Path(sys.argv[1])
    (out / "small").mkdir(parents=True, exist_ok=True)
    truth = {}
    for folder in map(Path, sys.argv[2:]):
        pages = sorted(
            path
            for path in folder.iterdir()
            if path.suffix.lower() in {".jpg", ".jpeg", ".png"} and not path.name.startswith("ruled-")
        )
        for path in pages:
            page = ImageOps.exif_transpose(Image.open(path)).convert("RGB")
            scale = min(1.0, MAX_SIDE / max(page.size))
            if scale < 1.0:
                page = page.resize((round(page.width * scale), round(page.height * scale)), Image.LANCZOS)
            for turn in TURNS:
                name = f"{folder.name}-{path.stem}-{turn}.jpg"
                # PIL turns counter-clockwise for a positive angle.
                turned = page.rotate(-turn, expand=True)
                turned.save(out / name, quality=88)
                small = turned.copy()
                small.thumbnail((SMALL_SIDE, SMALL_SIDE), Image.LANCZOS)
                small.save(out / "small" / name, quality=80)
                truth[name] = turn
    (out / "truth.json").write_text(json.dumps(truth, indent=1) + "\n")
    print(f"{len(truth)} images in {out}")


main()
