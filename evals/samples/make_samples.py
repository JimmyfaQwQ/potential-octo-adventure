"""Makes the sample pages in this folder from three of the mockup boards.

The samples exist so the eval scripts can be run before any real handwriting
is available. They are the boards' own example working (a block on a rough
incline), set in a handwriting font, with a number printed in the left margin
of each line the way the ink core will print them. They are not real
handwriting and say nothing about how well a model reads it.

Run from the repository root:

    uv run --no-project --with playwright==1.65.2 python evals/samples/make_samples.py

The other pages (a page with only an answer on it, pages for a second look)
are drawn by this script itself. Add --drawn to make just those; they need
nothing from the network.
"""

import base64
import os
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

HERE = Path(__file__).resolve().parent
BOARDS = HERE.parents[1] / "docs" / "mockup" / "boards"

# board file -> sample name
PAGES = {
    "Practice.dc.html": "incline-slip",
    "PracticeOffTrack.dc.html": "incline-off-track",
    "PracticeComplete.dc.html": "incline-complete",
}

# Runs in the page. Leaves only the student's own lines on the paper and
# prints a number beside each one.
PREPARE = """
() => {
  const paper = document.querySelector('section.paper');
  const ink = 'rgb(31, 58, 110)';
  const isInk = (el) => getComputedStyle(el).color === ink;

  // Everything on the paper that is not the student's ink goes: the toolbar,
  // the buttons, the companion's card and notes, the calculator's grey sums.
  for (const el of paper.querySelectorAll('*')) {
    if (el.closest('[data-keep]')) continue;
    const keep = isInk(el) || el.querySelector('*') && [...el.querySelectorAll('*')].some(isInk);
    if (!keep) el.remove();
  }
  // The violet underline the companion draws under a number.
  for (const el of paper.querySelectorAll('span span')) el.style.border = '0';

  // One line of writing per distinct vertical position.
  const lines = [...paper.querySelectorAll('*')].filter((el) => isInk(el) && !isInk(el.parentElement));
  const tops = [...new Set(lines.map((el) => Math.round(el.getBoundingClientRect().top)))].sort((a, b) => a - b);
  const box = paper.getBoundingClientRect();
  tops.forEach((top, index) => {
    const number = document.createElement('div');
    number.dataset.keep = '1';
    number.textContent = String(index + 1);
    number.style.cssText = 'position:absolute;left:28px;font:500 20px Inter,system-ui,sans-serif;color:#636878;' +
      'top:' + (top - box.top + 12) + 'px';
    paper.append(number);
  });
  // Crop the paper just below the last line.
  const bottom = Math.max(...lines.map((el) => el.getBoundingClientRect().bottom));
  paper.style.minHeight = '0';
  paper.style.flex = 'none';
  paper.style.alignSelf = 'flex-start';
  paper.style.height = (bottom - box.top + 48) + 'px';
  paper.style.width = box.width + 'px';
  return tops.length;
}
"""


# Pages no board shows: a page with only a final answer on it (evals/plan.json,
# scenario S10) and pages for a second look (S11). They are drawn here in the
# boards' styles, with the fonts the website itself ships. The multiple-choice
# question is made up.
FONTS = HERE.parents[1] / "node_modules" / "@fontsource-variable"


def font(path: str) -> str:
    """A font file as a data URL. A page built from a string may not load files from disk."""
    data = base64.b64encode((FONTS / path).read_bytes()).decode("ascii")
    return f"url(data:font/woff2;base64,{data})"


STYLE = f"""
@font-face {{ font-family: Caveat; font-weight: 400 700;
  src: {font("caveat/files/caveat-latin-wght-normal.woff2")}; }}
@font-face {{ font-family: Inter; font-weight: 100 900;
  src: {font("inter/files/inter-latin-wght-normal.woff2")}; }}
@font-face {{ font-family: "Source Serif 4"; font-weight: 200 900;
  src: {font("source-serif-4/files/source-serif-4-latin-wght-normal.woff2")}; }}
body {{ margin: 0; background: #F6F4EE; }}
.question {{ width: 300px; padding: 20px; background: #FBFAF6; border: 1px solid #E3DFD4; border-radius: 12px;
  font: 16px/1.5 "Source Serif 4", Georgia, serif; color: #1D2026; }}
.question p {{ margin: 0 0 8px; }}
.paper {{ position: relative; width: 760px; height: 150px; background-color: #FFFFFF;
  background-image: radial-gradient(#DAD6CB 1px, transparent 1px); background-size: 24px 24px; }}
.number {{ position: absolute; left: 28px; font: 500 20px Inter, system-ui, sans-serif; color: #636878; }}
.line {{ position: absolute; left: 96px; font: 36px/1.2 Caveat, cursive; color: #1F3A6E; }}
.line s {{ text-decoration-thickness: 3px; }}
.line .gap {{ display: inline-block; }}
"""
VECTOR_QUESTION = """
<div class="question">
  <p>Which of these is a vector quantity?</p>
  <p>A. speed</p><p>B. distance</p><p>C. velocity</p><p>D. energy</p>
</div>
"""
# The three lines of the board "Practice", for pages that go on from them
# (scenario S11, a second look).
SLIP = ["Ep = mgh = 0.40 × 9.81 × 85", "Ek = ½ mv² = ½ × 0.40 × 3.2²", "W = Ep − Ek"]
DRAWN_PAGES = {
    "vector-choice-only": ["C"],
    "vector-choice-wrong": ["A"],
    "incline-number-only": ["1.3 J"],
    "incline-second-two-answers": [*SLIP, "Ep = 0.40 × 9.81 × 0.85"],
    "incline-second-elsewhere": [*SLIP, "W = 333.5 − 2.05"],
}
# A page where the student crossed numbers out and wrote the new ones above
# and below, as on paper (scenario S12). The question is made up.
HEATER_QUESTION = """
<div class="question">
  <p>A heater works at a voltage of 12 V. The current in it is 3.0 A. It is switched on for 20 s.</p>
  <p>Calculate the energy transferred by the heater. [2]</p>
</div>
"""
DRAWN_PAGES["heater-crossed-out"] = [
    '<span class="gap" style="width: 150px"></span>36',
    "12 × 3 = <s>38</s> W",
    "<s>38</s> × 20 = <s>760</s> J",
    '36<span class="gap" style="width: 175px"></span>720',
]
# A page whose numbers come out but whose writing does not: the power of ten
# is written as "× 5" on each line that carries it, so 2.4 × 10⁵ J reads as
# 12 J. It tests whether the page is read as written (scenario S2). The
# question is made up.
CAR_QUESTION = """
<div class="question">
  <p>A car of mass 1600 kg starts from rest. A resultant force of 3.0 × 10³ N acts on it in the direction of
  motion while it travels 80 m.</p>
  <p>Calculate the final speed of the car. [3]</p>
</div>
"""
DRAWN_PAGES["car-power-of-ten"] = [
    "W = 3 × 10³ × 80 = 2.4 × 5 J",
    "E = 2.4 × 5 = ½ mv²",
    "v = √(2W / 1600) = 17",
]
# A question with two parts, each with its own thing to look at, and a page
# for it (scenario S13). The question is made up.
CAR_PARTS_QUESTION = """
<div class="question">
  <p>A car of mass 1600 kg starts from rest. A resultant force of 3.0 × 10³ N acts on it in the direction of
  motion while it travels 80 m.</p>
  <p>(i) State what the product of the force and the distance travelled represents. [1]</p>
  <p>(ii) Calculate the final speed of the car. [3]</p>
</div>
"""
DRAWN_PAGES["car-two-parts"] = [
    "(i) the total impulse",
    "(ii) W = 3 × 10³ × 80 = 2.4 × 5 J",
    "E = 2.4 × 5 = ½ mv²",
    "v = √(2W / 1600) = 17 m/s",
]
# The same two-part question with the website saying which part the student
# is on (scenario S16). On the first page only part (i) is answered, and it
# holds: the page is complete, and part (ii) is simply not reached yet. On
# the second the student is on part (ii), which has one slip: the square
# root is missing, so the speed comes out as 300.
DRAWN_PAGES["car-part-one-only"] = ["(i) the work done on the car"]
DRAWN_PAGES["car-part-two-current"] = [
    "(i) the work done on the car",
    "(ii) W = 3 × 10³ × 80 = 2.4 × 10⁵ J",
    "W = ½ mv²",
    "v = 2W / m = 4.8 × 10⁵ / 1600 = 300 m/s",
]
# The incline question worked through part (a), with part (b), an "explain"
# part worth three marks, answered thinly on one page and fully on the other
# (scenario S17). They are for looks that hold the question's mark scheme:
# against its three points for (b) the first page says one of them and the
# second, in the student's own words, all three.
COMPLETE = [
    "Ep = mgh = 0.40 × 9.81 × 0.85",
    "Ek = ½ mv² = ½ × 0.40 × 3.2²",
    "W = Ep − Ek = 3.34 − 2.05",
    "W = 1.3 J",
]
DRAWN_PAGES["incline-explain-thin"] = [*COMPLETE, "(b) no friction so it goes faster"]
DRAWN_PAGES["incline-explain-full"] = [
    *COMPLETE,
    "(b) smooth: no work done against friction",
    "so all the Ep lost turns into Ek",
    "more Ek at the bottom means bigger v",
]
# A new try at a question, with the try before it (scenario S19). The new
# try is a page like any other. The earlier try is drawn as the website
# draws a try that is put away: the same writing without the printed line
# numbers, which only the page the companion gives feedback on has.
OFF_TRACK = ["v² = u² + 2as", "3.2² = 0 + 2a(0.85)", "a = 6.02 m/s²", "F = ma = 0.40 × 6.02 = 2.4 N"]
DRAWN_PAGES["incline-again"] = [
    "h = 85 cm = 0.85 m",
    "Ep = 0.40 × 9.81 × 0.85 = 3.34",
    "Ek = ½ × 0.40 × 3.2² = 2.05",
    "W = 3.34 − 2.05 = 1.3 J",
]
DRAWN_PAGES["car-right"] = [
    "W = Fs = 3.0 × 10³ × 80 = 2.4 × 10⁵ J",
    "½ mv² = 2.4 × 10⁵",
    "v = √(2 × 2.4 × 10⁵ / 1600) = 17 m/s",
]
# Pages on which the method is whole and only the numbers are left, and pages
# with a worked-out number that is right or wrong (scenario S21; docs/
# milestones.md, step eight). The kettle question is made up and has two
# parts that are both calculations, so that the first has a part after it.
KETTLE_QUESTION = """
<div class="question">
  <p>An electric kettle heats 0.50 kg of water from 20 °C to 100 °C. The specific heat capacity of water is
  4200 J kg⁻¹ K⁻¹.</p>
  <p>(a) Calculate the energy transferred to the water. [2]</p>
  <p>(b) The kettle has a power of 2.0 kW. Calculate the time this takes. [2]</p>
</div>
"""
KETTLE_A = "(a) E = mcΔT = 0.50 × 4200 × 80 = 168 000 J"
DRAWN_PAGES["kettle-numbers-left"] = ["(a) E = mcΔT = 0.50 × 4200 × (100 − 20)"]
DRAWN_PAGES["kettle-right"] = [KETTLE_A]
DRAWN_PAGES["kettle-wrong-sum"] = ["(a) E = mcΔT = 0.50 × 4200 × 80 = 16 800 J"]
DRAWN_PAGES["kettle-wrong-unit"] = [KETTLE_A, "(b) t = E / P = 168 000 / 2.0 = 84 000 s"]
DRAWN_PAGES["kettle-unfinished"] = [KETTLE_A, "(b) P = 2.0 kW = 2000 W"]
DRAWN_PAGES["kettle-b-numbers-left"] = [KETTLE_A, "(b) t = E / P = 168 000 / 2000"]
DRAWN_PAGES["heater-numbers-left"] = ["P = VI = 12 × 3.0", "E = Pt"]
DRAWN_PAGES["heater-finished"] = ["P = VI = 12 × 3.0", "E = Pt", "E = 36 × 20 = 720 J"]
PLAIN_PAGES = {
    "incline-slip-plain": SLIP,
    "incline-off-track-plain": OFF_TRACK,
    "incline-complete-plain": COMPLETE,
    "vector-choice-wrong-plain": DRAWN_PAGES["vector-choice-wrong"],
    "car-power-of-ten-plain": DRAWN_PAGES["car-power-of-ten"],
    "car-two-parts-plain": DRAWN_PAGES["car-two-parts"],
}
LINE_STEP = 62


def make_drawn_pages(page) -> None:
    def show(body: str) -> None:
        page.set_content(f"<style>{STYLE}</style>{body}")
        page.evaluate("document.fonts.ready.then(() => true)")

    for name, question in {
        "vector-question": VECTOR_QUESTION,
        "heater-question": HEATER_QUESTION,
        "car-question": CAR_QUESTION,
        "car-parts-question": CAR_PARTS_QUESTION,
        "kettle-question": KETTLE_QUESTION,
    }.items():
        show(question)
        page.locator(".question").screenshot(path=str(HERE / f"{name}.png"))
    for name, lines in {**DRAWN_PAGES, **PLAIN_PAGES}.items():
        numbered = name not in PLAIN_PAGES
        rows = "".join(
            (f'<div class="number" style="top: {62 + index * LINE_STEP}px">{index + 1}</div>' if numbered else "")
            + f'<div class="line" style="top: {48 + index * LINE_STEP}px">{line}</div>'
            for index, line in enumerate(lines)
        )
        height = 150 + (len(lines) - 1) * LINE_STEP
        show(f'<div class="paper" style="height: {height}px">{rows}</div>')
        page.locator(".paper").screenshot(path=str(HERE / f"{name}.png"))
        print(f"{name}: {len(lines)} lines" + (", numbered" if numbered else ", no numbers"))


def main() -> None:
    proxy = os.environ.get("https_proxy") or os.environ.get("HTTPS_PROXY")
    if "--drawn" in sys.argv:
        # These pages need nothing from the network.
        with sync_playwright() as p:
            browser = p.chromium.launch()
            make_drawn_pages(browser.new_page(viewport={"width": 1280, "height": 800}, device_scale_factor=1.5))
            browser.close()
        return
    counts = {}
    with sync_playwright() as p:
        browser = p.chromium.launch(proxy={"server": proxy} if proxy else None)
        page = browser.new_page(viewport={"width": 1280, "height": 800}, device_scale_factor=1.5)
        for board, name in PAGES.items():
            page.goto((BOARDS / board).as_uri(), wait_until="networkidle")
            page.evaluate("document.fonts.ready")
            if name == "incline-slip":
                page.locator("aside > div").first.screenshot(path=str(HERE / "incline-question.png"))
            counts[name] = page.evaluate(PREPARE)
            page.locator("section.paper").screenshot(path=str(HERE / f"{name}.png"))
        make_drawn_pages(page)
        browser.close()
    for name, count in counts.items():
        print(f"{name}: {count} numbered lines")


if __name__ == "__main__":
    main()
