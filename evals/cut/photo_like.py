"""Makes clean pages look like phone photos: tilted, in perspective, unevenly lit, on a desk.

These stand in for real photos until some are taken. They show whether the
model still reads the ruler on a page that is not square to it; they say
nothing about a creased sheet, a thumb over a corner or a dim room.

    uv run --no-project --with pillow --with numpy python -I evals/cut/photo_like.py \
        evals/data/cut-photos/<short-name> evals/data/cut/<paper>/page-03.jpg [more pages]

Then run pages.py on the folder it wrote, as for any folder of photos.
"""
import random
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

random.seed(7)
out = Path(sys.argv[1])
out.mkdir(parents=True, exist_ok=True)

for index, name in enumerate(sys.argv[2:], start=1):
    page = Image.open(name).convert("RGB")
    w, h = page.size
    # A desk larger than the page.
    desk = Image.new("RGB", (int(w * 1.16), int(h * 1.12)), (92, 74, 58))
    angle = random.uniform(-3.0, 3.0)
    turned = page.rotate(angle, expand=True, resample=Image.BICUBIC, fillcolor=(92, 74, 58))
    desk.paste(turned, ((desk.width - turned.width) // 2, (desk.height - turned.height) // 2))
    # Perspective: the far edge of the page is narrower than the near edge.
    W, H = desk.size
    squeeze = random.uniform(0.03, 0.07) * W
    lean = random.uniform(-0.02, 0.02) * W
    src = [(squeeze + lean, 0), (W - squeeze + lean, 0), (W, H), (0, H)]
    dst = [(0, 0), (W, 0), (W, H), (0, H)]
    rows = []
    for (x, y), (u, v) in zip(dst, src):
        rows.append([x, y, 1, 0, 0, 0, -u * x, -u * y])
        rows.append([0, 0, 0, x, y, 1, -v * x, -v * y])
    coefficients = np.linalg.solve(np.array(rows, dtype=float), np.array([c for point in src for c in point], dtype=float))
    # PIL maps output to input, so solving dst -> src gives a page that narrows towards the top.
    photo = desk.transform((W, H), Image.PERSPECTIVE, list(coefficients), Image.BICUBIC, fillcolor=(92, 74, 58))
    # Uneven light: a shadow across one corner, and a warm cast.
    pixels = np.asarray(photo).astype(float)
    ys, xs = np.mgrid[0:H, 0:W]
    corner = random.choice([(0, 0), (W, 0), (0, H), (W, H)])
    distance = np.hypot(xs - corner[0], ys - corner[1]) / np.hypot(W, H)
    light = 0.62 + 0.38 * np.clip(distance * 1.6, 0, 1)
    pixels = pixels * light[..., None] * np.array([1.0, 0.97, 0.9])
    pixels += np.random.default_rng(index).normal(0, 4, pixels.shape)
    photo = Image.fromarray(np.clip(pixels, 0, 255).astype("uint8")).filter(ImageFilter.GaussianBlur(0.7))
    photo.save(out / f"{index:02d}.jpg", quality=72)
print(f"{len(sys.argv) - 2} photo-like pages in {out}")
