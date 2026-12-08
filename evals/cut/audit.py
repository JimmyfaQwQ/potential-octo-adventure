"""Checks a cutting run against the pixels of the pages.

A person judging the report sees whether a question was cut right. This
script answers two narrower things for every paper in a run, without anyone
looking:

- For each edge of each strip: does the cut go through ink, or pass within a
  few pixels of the question's own ink.
- For each page: which bands of ink lie outside every strip. Those should be
  headers, footers and "continues on the following page" lines; anything
  else is a piece of a question that was left out.

It only makes sense for pages drawn from a PDF. On a photo, shadows and tilt
count as ink.

    uv run --no-project --with pillow --with numpy python -I evals/cut/audit.py \
        evals/data/runs/<run>/results.json evals
"""
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image

results, evals = Path(sys.argv[1]), Path(sys.argv[2])
run = json.loads(results.read_text())


def ink_rows(path):
    grey = np.asarray(Image.open(path).convert("L"))
    # A row has ink when enough of its pixels are dark. Thin vertical rules
    # (the sides of an answer box) are two pixels wide, so ask for more.
    # The papers tested so far print a hatched bar down the right edge, which
    # puts ink on every few rows of the page; look at the columns between.
    grey = grey[:, int(grey.shape[1] * 0.06) : int(grey.shape[1] * 0.93)]
    dark = (grey < 150).sum(axis=1)
    return dark >= 4, grey.shape[0]


for paper in run["papers"]:
    folder = evals / "data/cut" / paper["name"]
    rows = {}
    for page in paper["pages"]:
        rows[page["page"]] = ink_rows(folder / page["file"])
    through = 0
    edges = 0
    tight = []
    covered = {number: np.zeros(height, dtype=bool) for number, (_, height) in rows.items()}
    for question in paper["cut"]["questions"]:
        for strip in question["strips"]:
            ink, height = rows[strip["page"]]
            for side in ("from", "to"):
                y = min(height - 1, round(strip[side] / 100 * height))
                edges += 1
                above = next((d for d in range(0, 200) if y - d < 0 or ink[y - d]), 200)
                below = next((d for d in range(0, 200) if y + d >= height or ink[y + d]), 200)
                if ink[y]:
                    through += 1
                    tight.append((question["number"], strip["page"], side, strip[side], "THROUGH INK"))
                else:
                    inside = below if side == "from" else above
                    if inside <= 3:
                        tight.append((question["number"], strip["page"], side, strip[side], f"{inside}px from its own ink"))
            top = round(strip["from"] / 100 * height)
            bottom = round(strip["to"] / 100 * height)
            covered[strip["page"]][top:bottom] = True
    print(f"== {paper['name']}: {edges} edges, {through} cut through ink")
    for item in tight:
        print("   edge:", *item)
    for number, (ink, height) in rows.items():
        if not covered[number].any():
            continue
        loose = ink & ~covered[number]
        # Group into bands, in ruler marks.
        bands = []
        start = None
        for y in range(height):
            if loose[y] and start is None:
                start = y
            if not loose[y] and start is not None:
                if bands and start - bands[-1][1] < 12:
                    bands[-1][1] = y
                else:
                    bands.append([start, y])
                start = None
        if start is not None:
            bands.append([start, height])
        marks = [(round(a / height * 100, 1), round(b / height * 100, 1)) for a, b in bands]
        middle = [band for band in marks if band[0] > 7.5 and band[1] < 92]
        if middle:
            print(f"   page {number}: ink outside every strip at marks {middle}")
