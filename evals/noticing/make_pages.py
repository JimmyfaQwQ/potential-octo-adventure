"""Draws the pages of the made-up students in students.json.

For each try: its question, one numbered page for every look, and for a try
that is tried again later, its last page without line numbers, the way the
website draws a try that is put away. They are drawn in the same styles as
the sample pages (evals/samples/make_samples.py) and are not real
handwriting.

Run from the repository root. Nothing is fetched from the network.

    uv run --no-project --with playwright==1.65.2 python evals/noticing/make_pages.py

The pictures go to evals/data/noticing/pages/, which stays on this machine.
"""

import html
import json
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "samples"))

from make_samples import LINE_STEP, STYLE  # noqa: E402

OUT = HERE.parent / "data" / "noticing" / "pages"


def main() -> None:
    students = json.loads((HERE / "students.json").read_text(encoding="utf-8"))["students"]
    OUT.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as p:
        browser = p.chromium.launch()
        page = browser.new_page(viewport={"width": 1280, "height": 800}, device_scale_factor=1.5)

        def show(body: str) -> None:
            page.set_content(f"<style>{STYLE}</style>{body}")
            page.evaluate("document.fonts.ready.then(() => true)")

        def draw(name: str, lines: list[str], numbered: bool) -> None:
            rows = "".join(
                (f'<div class="number" style="top: {62 + index * LINE_STEP}px">{index + 1}</div>' if numbered else "")
                + f'<div class="line" style="top: {48 + index * LINE_STEP}px">{html.escape(line)}</div>'
                for index, line in enumerate(lines)
            )
            height = 150 + (len(lines) - 1) * LINE_STEP
            show(f'<div class="paper" style="height: {height}px">{rows}</div>')
            page.locator(".paper").screenshot(path=str(OUT / f"{name}.png"))

        count = 0
        for student in students:
            tried_again = {a_try["again"] for a_try in student["tries"] if "again" in a_try}
            for a_try in student["tries"]:
                paragraphs = "".join(f"<p>{html.escape(text)}</p>" for text in a_try["question"])
                show(f'<div class="question">{paragraphs}</div>')
                page.locator(".question").screenshot(path=str(OUT / f"{a_try['id']}-question.png"))
                for index, look in enumerate(a_try["looks"]):
                    draw(f"{a_try['id']}-look{index + 1}", look["lines"], numbered=True)
                    count += 1
                if a_try["id"] in tried_again:
                    draw(f"{a_try['id']}-plain", a_try["looks"][-1]["lines"], numbered=False)
        browser.close()
    print(f"{count} pages of working in {OUT}")


if __name__ == "__main__":
    main()
