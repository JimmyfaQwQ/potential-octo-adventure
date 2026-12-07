"""Makes the pages for the line-number experiment.

Each page is a few lines of physics working set in the handwriting font,
rendered by the app's own code (the core groups the lines, the canvas draws
them and prints a number beside each). Because the text is known, a model's
reading of "which number is beside which line" can be scored without a
person. The pages are not real handwriting: the experiment tests whether a
model can use printed line numbers at all, not whether it can read a hand.

Needs the dev server running (`npm run dev`). Run from the repository root:

    uv run --no-project --with playwright==1.65.2 python evals/line-numbers/make_pages.py

Writes the images and truth.json into evals/data/line-numbers/ (not committed).
"""

import base64
import json
import os
from pathlib import Path

from playwright.sync_api import sync_playwright

OUT = Path(__file__).resolve().parents[1] / "data" / "line-numbers"
APP = os.environ.get("APP", "http://localhost:5173")


def column(x, y, step, texts):
    return [{"x": x, "y": y + i * step, "text": text} for i, text in enumerate(texts)]


# None of these is the question used as an example in companion/instructions.md.
PAGES = {
    "one-column": (
        34,
        column(120, 80, 62, [
            "Q = CV = 470e-6 × 12",
            "Q = 5.64e-3 C",
            "tau = RC = 2200 × 470e-6",
            "tau = 1.03 s",
            "V = 12 × e^(-2/1.03) = 1.7 V",
        ]),
    ),
    "two-columns": (
        32,
        column(100, 80, 60, ["F = BIL", "F = 0.25 × 3.0 × 0.40", "F = 0.30 N"])
        + column(640, 84, 60, ["W = Fd", "W = 0.30 × 0.15", "W = 0.045 J"]),
    ),
    "dense": (
        30,
        column(90, 60, 46, [
            "lambda = v / f",
            "lambda = 340 / 256",
            "lambda = 1.33 m",
            "L = lambda / 4",
            "L = 0.33 m",
            "f3 = 3 × 256",
            "f3 = 768 Hz",
            "next: check end correction",
        ]),
    ),
    "long-page": (
        30,
        column(110, 60, 52, [
            "p1 = m1 u1 = 0.50 × 4.0",
            "p1 = 2.0 kg m/s",
            "p2 = 0",
            "total p before = 2.0 kg m/s",
            "after: (m1 + m2) v = 2.0",
            "v = 2.0 / 0.75",
            "v = 2.67 m/s",
            "Ek before = 0.5 × 0.50 × 16",
            "Ek before = 4.0 J",
            "Ek after = 0.5 × 0.75 × 2.67^2",
            "Ek after = 2.67 J",
            "lost = 4.0 - 2.67 = 1.33 J",
            "inelastic: Ek not conserved",
            "momentum still conserved",
        ]),
    ),
    "offset-and-uneven": (
        36,
        [
            {"x": 420, "y": 90, "text": "n1 sin a = n2 sin b"},
            {"x": 300, "y": 168, "text": "1.00 × sin 40 = 1.50 × sin b"},
            {"x": 460, "y": 240, "text": "sin b = 0.428"},
            {"x": 380, "y": 330, "text": "b = 25.4 degrees"},
        ],
    ),
}


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    truth = {}
    with sync_playwright() as p:
        browser = p.chromium.launch()
        page = browser.new_page(viewport={"width": 1280, "height": 800})
        page.goto(APP + "/dev/ink", wait_until="networkidle")
        page.wait_for_function("window.devInk !== undefined")
        for name, (font_pixels, lines) in PAGES.items():
            result = page.evaluate(
                """async ([lines, fontPixels]) => {
                     const made = await window.devInk.renderTyped(lines, fontPixels);
                     const bytes = new Uint8Array(await made.blob.arrayBuffer());
                     let binary = '';
                     for (const byte of bytes) binary += String.fromCharCode(byte);
                     return { png: btoa(binary), numbers: made.numbers };
                   }""",
                [lines, font_pixels],
            )
            (OUT / f"{name}.png").write_bytes(base64.b64decode(result["png"]))
            # The text beside each printed number, as the core numbered the lines.
            by_number = {str(number): line["text"] for number, line in zip(result["numbers"], lines)}
            truth[name] = by_number
            print(f"{name}: {len(lines)} lines, numbered {sorted(int(n) for n in by_number)}")
        browser.close()
    (OUT / "truth.json").write_text(json.dumps(truth, indent=2, ensure_ascii=False) + "\n")


if __name__ == "__main__":
    main()
