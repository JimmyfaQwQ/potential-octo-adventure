"""Finds which way up a page is from its pixels alone, and checks itself against the test set.

This is the method a browser could run by itself, written here first to see
whether it is good enough (the test set comes from make_set.py). It needs no
model and no reading of the words. It rests on two things true of printed
English:

1. Lines of text run across the page. Summing the ink along a row gives a
   profile that jumps up and down from line to gap; summing along a column
   gives a smooth one. Whichever direction jumps more is the direction the
   lines run. That settles "on its side or not".

2. Within a line, more ink sticks up above the body of the letters than
   hangs below it: capitals, digits and b d f h k l t rise; only g j p q y
   drop. Whichever side of the line's body has more ink is the top. That
   settles "upside down or not".

A photo is never quite square to the page, and a slant of a few degrees
smears a profile taken across the whole width. So the page is looked at in
narrow strips, each straight enough on its own, and the strips are added up.

    uv run --no-project --with pillow --with numpy python -I evals/orient/find_turn.py evals/data/orient

Prints how many of the set it got right, by where the page came from, and
every miss.
"""

import json
import sys
from collections import defaultdict
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

STRIPS = 8
# Below these the method says it is not sure. A page with almost nothing on
# it gives it little to go on, and so does a line whose top and bottom weigh
# about the same. On the test set every miss fell below them.
SURE_SIDE = 0.05
SURE_TOP = 0.03
# A line of text is between these many pixels tall on a page 1600 long.
LINE_MIN, LINE_MAX = 8, 40


def ink_of(page: Image.Image) -> np.ndarray:
    """True where the page is darker than its surroundings: print, not shadow."""
    grey = page.convert("L")
    around = grey.filter(ImageFilter.BoxBlur(24))
    return (np.asarray(around, dtype=np.int16) - np.asarray(grey, dtype=np.int16)) > 30


def smooth(profile: np.ndarray, width: int = 5) -> np.ndarray:
    return np.convolve(profile, np.ones(width) / width, mode="same")


def jumpiness(ink: np.ndarray) -> float:
    """How unevenly the ink is spread over the rows: the middle value over vertical strips.

    Lines of text running across leave rows full of ink and rows with none;
    the same lines seen along their length spread their ink over every
    column. The profile is smoothed first, so that what counts is line
    against gap and not one letter's stroke against the next. The middle
    strip is taken, not the average, so that a barcode in one corner does not
    speak for the page.
    """
    scores = []
    for strip in np.array_split(ink, STRIPS, axis=1):
        profile = smooth(strip.sum(axis=1).astype(float))
        if profile.mean() > 0:
            scores.append(profile.std() / profile.mean())
    return float(np.median(scores)) if scores else 0.0


def lines_of(profile: np.ndarray) -> list[tuple[int, int]]:
    """The runs of rows that hold a line of text."""
    if profile.max() <= 0:
        return []
    level = 0.25 * np.percentile(profile, 97)
    filled = profile > level
    runs = []
    start = None
    for row, on in enumerate(filled):
        if on and start is None:
            start = row
        if not on and start is not None:
            runs.append((start, row))
            start = None
    if start is not None:
        runs.append((start, len(filled)))
    return [(a, b) for a, b in runs if LINE_MIN <= b - a <= LINE_MAX]


def top_heaviness(ink: np.ndarray) -> tuple[float, int]:
    """Above zero when more ink rises above the lines' bodies than hangs below. Also how many lines voted.

    Every line of text gets one vote, weighted by how lopsided it is, so that
    a barcode or a heavy rule cannot outvote the text by sheer ink.
    """
    votes = []
    for strip in np.array_split(ink, STRIPS, axis=1):
        profile = strip.sum(axis=1).astype(float)
        runs = lines_of(profile)
        for index, (a, b) in enumerate(runs):
            line = profile[a:b]
            body = np.flatnonzero(line > 0.6 * line.max())
            top, bottom = a + body[0], a + body[-1] + 1
            # Risers and droppers are thin and may fall outside the run: look a little past it.
            reach = max(3, (bottom - top) // 2 + 2)
            up_to = max(top - reach, runs[index - 1][1] if index > 0 else 0)
            down_to = min(bottom + reach, runs[index + 1][0] if index + 1 < len(runs) else len(profile))
            above = profile[up_to:top].sum()
            below = profile[bottom:down_to].sum()
            if above + below > 0.05 * profile[top:bottom].sum():
                votes.append((above - below) / (above + below))
    return (float(np.mean(votes)) if votes else 0.0), len(votes)


def find_turn(page: Image.Image) -> tuple[int, dict]:
    """How far the page has been turned clockwise from upright: 0, 90, 180 or 270."""
    ink = ink_of(page)
    across = jumpiness(ink)
    down = jumpiness(ink.T)
    on_its_side = down > across
    # Make the lines run across. np.rot90 turns counter-clockwise.
    level = np.rot90(ink) if on_its_side else ink
    heavy, count = top_heaviness(level)
    upside_down = heavy < 0
    if on_its_side:
        # Turned counter-clockwise once to level it. If that came out upright, the page was turned 90 clockwise.
        turn = 270 if upside_down else 90
    else:
        turn = 180 if upside_down else 0
    sure = abs(down - across) / max(down, across, 1e-9) >= SURE_SIDE and abs(heavy) >= SURE_TOP
    return turn, {
        "sure": bool(sure),
        "across": round(float(across), 2),
        "down": round(float(down), 2),
        "top_heavy": round(float(heavy), 3),
        "lines": count,
    }


def main() -> None:
    folder = Path(sys.argv[1])
    truth = json.loads((folder / "truth.json").read_text())
    right = defaultdict(int)
    total = defaultdict(int)
    sure = {"right": 0, "wrong": 0}
    unsure = {"right": 0, "wrong": 0}
    misses = []
    for name, turn in sorted(truth.items()):
        source = name.split("-page-")[0].split("-photo-")[0]
        found, details = find_turn(Image.open(folder / name))
        total[source] += 1
        (sure if details["sure"] else unsure)["right" if found == turn else "wrong"] += 1
        if found == turn:
            right[source] += 1
        else:
            misses.append((name, turn, found, details))
    for source in total:
        print(f"{source}: {right[source]} of {total[source]}")
    print(f"all: {sum(right.values())} of {sum(total.values())}")
    print(f"when sure: {sure['right']} right, {sure['wrong']} wrong")
    print(f"when not sure: {unsure['right']} right, {unsure['wrong']} wrong")
    for name, turn, found, details in misses:
        print(f"  miss {name}: is {turn}, said {found}; {details}")


if __name__ == "__main__":
    main()
