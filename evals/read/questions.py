"""Makes each question's picture from a paper that has been cut.

In the product the browser does this when a paper is kept: the strips the
model pointed to are stacked from top to bottom into one image
(web/src/bring/crop.ts), and that image is the question from then on. This
script does the same from a cutting run, so that reading a question's parts
can be measured on the pictures the product would have.

    uv run --no-project --with pillow python -I evals/read/questions.py \
        evals/data/runs/<a cutting run>/results.json <paper's short name> evals/data/read/<short-name> [--first N]

`--first N` keeps the first N questions only, for a long multiple-choice
paper. The output goes under evals/data/, which stays on this machine.
"""

import json
import sys
from pathlib import Path

from PIL import Image


def main() -> None:
    args = sys.argv[1:]
    first = None
    if "--first" in args:
        at = args.index("--first")
        first = int(args[at + 1])
        del args[at : at + 2]
    if len(args) != 3:
        sys.exit(__doc__)
    results, name, out = Path(args[0]), args[1], Path(args[2])
    run = json.loads(results.read_text())
    paper = next(paper for paper in run["papers"] if paper["name"] == name and paper["cut"])
    pages_dir = (results.parent / paper["imagesFrom"]).resolve()
    files = {page["page"]: pages_dir / page["file"] for page in paper["pages"]}
    out.mkdir(parents=True, exist_ok=True)
    listed = []
    for question in paper["cut"]["questions"][:first]:
        pieces = []
        for strip in question["strips"]:
            page = Image.open(files[strip["page"]]).convert("RGB")
            top = round(strip["from"] / 100 * page.height)
            bottom = round(strip["to"] / 100 * page.height)
            pieces.append(page.crop((0, top, page.width, max(top + 1, bottom))))
        picture = Image.new("RGB", (max(p.width for p in pieces), sum(p.height for p in pieces)), "white")
        y = 0
        for piece in pieces:
            picture.paste(piece, (0, y))
            y += piece.height
        file = f"q-{question['number']}.jpg"
        picture.save(out / file, quality=90)
        listed.append(
            {
                "number": question["number"],
                "file": file,
                "width": picture.width,
                "height": picture.height,
                "words": question["words"],
                "marks": question["marks"],
            }
        )
    (out / "questions.json").write_text(json.dumps({"questions": listed}, indent=2) + "\n")
    print(f"{len(listed)} questions in {out}")


main()
