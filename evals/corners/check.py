"""Checks a model's answers about pages' corners and way up (from ask.ts) against the test set.

For every photo: whether the way up was right. For the made photos, whose
corners are known: how far each answered corner is from the true one, in
percent of the photo's size, and how crooked the page's true edges still are
once it is pulled flat by the answered corners. Every page is saved pulled
flat and turned upright, for looking at.

    uv run --no-project --with pillow --with numpy python -I evals/corners/check.py \
        evals/data/corners evals/data/corners/answers-<model>.json

Flattened pages are written to <set>/flat-<answers name>/.
"""

import json
import math
import sys
from pathlib import Path

import numpy as np
from PIL import Image


def coefficients(into, out_of):
    rows = []
    for (x, y), (u, v) in zip(into, out_of):
        rows.append([x, y, 1, 0, 0, 0, -u * x, -u * y])
        rows.append([0, 0, 0, x, y, 1, -v * x, -v * y])
    return np.linalg.solve(np.array(rows, dtype=float), np.array([c for point in out_of for c in point], dtype=float))


def carry(numbers, point):
    """Where the eight numbers send a point."""
    a, b, c, d, e, f, g, h = numbers
    x, y = point
    return ((a * x + b * y + c) / (g * x + h * y + 1), (d * x + e * y + f) / (g * x + h * y + 1))


def flatten(photo: Image.Image, corners):
    """The page pulled flat: the four corners become the corners of an upright rectangle."""
    points = [(x / 100 * photo.width, y / 100 * photo.height) for x, y in corners]
    side = lambda a, b: math.dist(points[a], points[b])
    width = round((side(0, 1) + side(3, 2)) / 2)
    height = round((side(0, 3) + side(1, 2)) / 2)
    flat = [(0, 0), (width, 0), (width, height), (0, height)]
    page = photo.transform((width, height), Image.PERSPECTIVE, list(coefficients(flat, points)), Image.BICUBIC, fillcolor=(255, 255, 255))
    return page, coefficients(points, flat), (width, height)


def main() -> None:
    folder, answers_file = Path(sys.argv[1]), Path(sys.argv[2])
    truth = json.loads((folder / "truth.json").read_text())
    answers = json.loads(answers_file.read_text())
    out = folder / f"flat-{answers_file.stem.removeprefix('answers-')}"
    out.mkdir(exist_ok=True)

    errors = []
    slants = []
    unanswered = []
    worst = []
    turns_right = 0
    for name, true in sorted(truth.items()):
        true_corners = true["corners"]
        answer = answers.get(name)
        if not answer:
            unanswered.append(name)
            continue
        if answer["turn"] == true["turn"]:
            turns_right += 1
        else:
            print(f"  way up wrong: {name} is {true['turn']}, said {answer['turn']}")
        said = answer["corners"]
        if not said:
            unanswered.append(name)
            continue
        photo = Image.open(folder / name)
        try:
            page, forward, (width, height) = flatten(photo, said)
        except np.linalg.LinAlgError:
            unanswered.append(name)
            continue
        # Turned back by what the model said, as the product would.
        page = page.rotate(answer["turn"], expand=True)
        page.thumbnail((900, 900))
        page.save(out / name, quality=80)
        if true_corners is None:
            continue
        distances = [math.dist(a, b) for a, b in zip(said, true_corners)]
        errors += distances
        # Where the page's true corners land once pulled flat, and how far the true edges are from level and plumb.
        landed = [carry(forward, (x / 100 * photo.width, y / 100 * photo.height)) for x, y in true_corners]
        edges = [(0, 1, 0.0), (3, 2, 0.0), (0, 3, 90.0), (1, 2, 90.0)]
        slant = max(
            abs(((math.degrees(math.atan2(landed[b][1] - landed[a][1], landed[b][0] - landed[a][0])) - level + 90) % 180) - 90)
            for a, b, level in edges
        )
        slants.append(slant)
        worst.append((max(distances), slant, name))

    made = sum(1 for true in truth.values() if true["corners"] is not None)
    print(f"{answers_file.name}: way up right on {turns_right} of {len(truth)}; corners usable on {len(truth) - len(unanswered)}")
    if errors:
        errors.sort()
        print(
            f"  made photos ({made}): corner off by {np.mean(errors):.1f}% of the photo on average, "
            f"median {np.median(errors):.1f}%, worst {max(errors):.1f}%; "
            f"{sum(1 for e in errors if e <= 2)} of {len(errors)} corners within 2%"
        )
        print(
            f"  after flattening, the page's own edges are off level by {np.mean(slants):.1f} degrees on average, "
            f"worst {max(slants):.1f}; {sum(1 for s in slants if s <= 1)} of {len(slants)} pages within 1 degree"
        )
        for distance, slant, name in sorted(worst, reverse=True)[:4]:
            print(f"    {name}: worst corner off {distance:.1f}%, edges off level {slant:.1f} degrees")
    for name in unanswered:
        print(f"  no usable corners: {name}")
    print(f"  flattened pages in {out}")


main()
