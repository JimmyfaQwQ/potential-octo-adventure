"""Reads the parts and marks of every question out of a paper's own text.

A PDF of a paper carries its text, so what is printed can be listed without
a model: each part's label and the number in square brackets beside it. The
list is what the model's reading of the question pictures is compared with
(check.py). It is made from the text alone, which goes wrong in its own
ways (a label drawn as part of a diagram, a bracketed number inside a
sentence), so it is printed for a person to read through once, and can be
corrected by hand in the file it writes.

    uv run --no-project --with pypdfium2 python -I evals/read/truth.py \
        <paper.pdf> evals/data/read/<short-name>/truth.json

Works for papers set out as "1." then "(a)" then "(i)", with marks as "[2]"
at the end of a line.
"""

import json
import re
import sys
from pathlib import Path

import pypdfium2

QUESTION = re.compile(r"^(\d{1,2})\.\s+\S")
LETTER = re.compile(r"^\(([a-h])\)")
ROMAN = re.compile(r"^(?:\([a-h]\)\s*)?\((i{1,3}|iv|v|vi{0,3})\)")
MARKS = re.compile(r"\[(\d{1,2})\]\s*$")
CONTINUED = re.compile(r"^\(Question (\d{1,2}) continued\)")


def main() -> None:
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    source, out = Path(sys.argv[1]), Path(sys.argv[2])
    questions: dict[str, list[dict]] = {}
    number = None
    letter = None
    roman = None
    for page in pypdfium2.PdfDocument(str(source)):
        for raw in page.get_textpage().get_text_range().splitlines():
            line = raw.strip()
            continued = CONTINUED.match(line)
            if continued:
                number = continued.group(1)
                continue
            started = QUESTION.match(line)
            # A new question's number is one more than the last, which keeps numbered lists inside a question out.
            if started and (number is None or int(started.group(1)) == int(number) + 1):
                number, letter, roman = started.group(1), None, None
                questions[number] = []
                line = line[len(started.group(1)) + 1 :].strip()
            if number is None:
                continue
            lettered = LETTER.match(line)
            if lettered:
                letter, roman = lettered.group(1), None
            numbered = ROMAN.match(line)
            if numbered:
                roman = numbered.group(1)
            marks = MARKS.search(line)
            if marks and letter:
                label = f"({letter})" + (f"({roman})" if roman else "")
                questions[number].append({"label": label, "marks": int(marks.group(1))})
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps({"questions": questions}, indent=2) + "\n")
    for number, parts in questions.items():
        total = sum(part["marks"] for part in parts)
        print(f"{number:>2}  {total:>2} marks  " + "  ".join(f"{part['label']}[{part['marks']}]" for part in parts))


main()
