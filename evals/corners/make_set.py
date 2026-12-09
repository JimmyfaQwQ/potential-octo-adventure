"""Builds the test set for finding the four corners of a photographed page.

A photo of a page is never square to it: the page comes out as a lopsided
four-sided shape, its lines slant, and the desk shows at the edges. Pulling
it flat needs the page's four corners (docs/decisions.md, step two). This
makes photos whose corners are known, so that whatever is asked for the
corners can be checked to the pixel.

Each clean page is laid on a desk with its four corners pushed about at
random, which gives tilt and perspective together, then lit unevenly,
blurred a little and saved as a phone would save it. Some desks are dark,
some nearly as pale as the paper, and now and then a corner falls just
outside the picture, as it does when a page fills the frame.

    uv run --no-project --with pillow --with numpy python -I evals/corners/make_set.py \
        evals/data/corners <clean page.jpg> [more pages]

Real photos can be added with --photos <folder>: they have no known corners
and are only looked at.

Every photo is then turned one of four ways, in rotation, because pages do
arrive on their side and upside down and the corners have to be found all
the same.

The output, under evals/data/, stays on this machine:

    <set>/<name>.jpg          the photo, 1600 on its longest side
    <set>/small/<name>.jpg    a copy 640 long, which is what the model is shown
    <set>/truth.json          name -> { "turn": how far the photo was turned clockwise,
                                        "corners": the sheet's corners in percent of the photo's
                                        width and height, in the order top-left, top-right,
                                        bottom-right, bottom-left as they lie in the photo;
                                        null for a real photo }

A first round of this test also gave the model a ruler along the top and the
left edge of each photo to read positions off. It did no better with it, so
the photos now go as they are.
"""

import json
import random
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter, ImageOps

MAX_SIDE = 1600
SMALL_SIDE = 640
TURNS = (0, 90, 180, 270)
DESKS = [(92, 74, 58), (60, 62, 66), (222, 219, 210), (232, 230, 224), (150, 140, 128)]


def coefficients(into, out_of):
    """The eight numbers PIL wants to map each point of `into` back to the point of `out_of` it shows."""
    rows = []
    for (x, y), (u, v) in zip(into, out_of):
        rows.append([x, y, 1, 0, 0, 0, -u * x, -u * y])
        rows.append([0, 0, 0, x, y, 1, -v * x, -v * y])
    return list(np.linalg.solve(np.array(rows, dtype=float), np.array([c for point in out_of for c in point], dtype=float)))


def photograph(page: Image.Image, seed: int):
    """The page as a photo, and where its four corners are in it, in pixels."""
    rng = random.Random(seed)
    w, h = page.size
    # The picture is a little larger than the page, like a phone held over it.
    W, H = int(w * rng.uniform(1.04, 1.2)), int(h * rng.uniform(1.03, 1.14))
    left, top = (W - w) / 2, (H - h) / 2
    corners = [(left, top), (left + w, top), (left + w, top + h), (left, top + h)]
    push = 0.07
    corners = [(x + rng.uniform(-push, push) * w, y + rng.uniform(-push, push) * h) for x, y in corners]
    if seed % 4 == 0:
        # A page that fills the frame: one edge runs just out of the picture.
        dx = -min(x for x, _ in corners) - 0.02 * w
        corners = [(x + dx, y) for x, y in corners]
    desk = rng.choice(DESKS)
    source = [(0, 0), (w, 0), (w, h), (0, h)]
    photo = page.transform((W, H), Image.PERSPECTIVE, coefficients(corners, source), Image.BICUBIC, fillcolor=desk)

    pixels = np.asarray(photo).astype(float)
    ys, xs = np.mgrid[0:H, 0:W]
    corner = rng.choice([(0, 0), (W, 0), (0, H), (W, H)])
    distance = np.hypot(xs - corner[0], ys - corner[1]) / np.hypot(W, H)
    light = 0.68 + 0.32 * np.clip(distance * 1.6, 0, 1)
    pixels = pixels * light[..., None] * np.array([1.0, 0.98, 0.93])
    pixels += np.random.default_rng(seed).normal(0, 4, pixels.shape)
    photo = Image.fromarray(np.clip(pixels, 0, 255).astype("uint8")).filter(ImageFilter.GaussianBlur(0.7))

    scale = MAX_SIDE / max(W, H)
    photo = photo.resize((round(W * scale), round(H * scale)), Image.LANCZOS)
    return photo, [(x / W * 100, y / H * 100) for x, y in corners]


def turned(photo: Image.Image, corners, turn: int):
    """The photo turned clockwise, and its corners where they now lie, named by their place in the turned photo."""
    if turn == 0:
        return photo, corners
    # PIL turns counter-clockwise for a positive angle.
    photo = photo.rotate(-turn, expand=True)
    if corners is None:
        return photo, None
    move = {90: lambda x, y: (100 - y, x), 180: lambda x, y: (100 - x, 100 - y), 270: lambda x, y: (y, 100 - x)}[turn]
    moved = [move(x, y) for x, y in corners]
    # Turned a quarter clockwise, the page's bottom-left is the photo's top-left, and so on round.
    first = {90: 3, 180: 2, 270: 1}[turn]
    return photo, moved[first:] + moved[:first]


def main() -> None:
    args = sys.argv[1:]
    photos = None
    if "--photos" in args:
        at = args.index("--photos")
        photos = Path(args[at + 1])
        del args[at : at + 2]
    if len(args) < 2:
        sys.exit(__doc__)
    out = Path(args[0])
    (out / "small").mkdir(parents=True, exist_ok=True)
    truth = {}

    def keep(name: str, photo: Image.Image, corners):
        turn = TURNS[len(truth) % 4]
        photo, corners = turned(photo, corners, turn)
        photo.save(out / f"{name}.jpg", quality=80)
        small = photo.copy()
        small.thumbnail((SMALL_SIDE, SMALL_SIDE), Image.LANCZOS)
        small.save(out / "small" / f"{name}.jpg", quality=82)
        truth[f"{name}.jpg"] = {
            "turn": turn,
            "corners": None if corners is None else [[round(x, 2), round(y, 2)] for x, y in corners],
        }

    seed = 0
    for path in map(Path, args[1:]):
        page = Image.open(path).convert("RGB")
        for copy in (1, 2):
            seed += 1
            photo, corners = photograph(page, seed)
            keep(f"made-{path.parent.name}-{path.stem}-{copy}", photo, corners)
    if photos:
        for path in sorted(photos.iterdir()):
            if path.suffix.lower() not in {".jpg", ".jpeg", ".png"}:
                continue
            photo = ImageOps.exif_transpose(Image.open(path)).convert("RGB")
            photo.thumbnail((MAX_SIDE, MAX_SIDE), Image.LANCZOS)
            keep(f"real-{path.stem}", photo, None)
    (out / "truth.json").write_text(json.dumps(truth, indent=1) + "\n")
    print(f"{len(truth)} photos in {out}")


main()
