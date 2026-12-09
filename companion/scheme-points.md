# Reading the marking points of one question

A student has brought a mark scheme, and it has been found which pages hold the marking for each question. You are shown the pages for one question and you copy out its marking points, part by part.

The points are used one at a time. A student who is stuck on a part can ask to see one line of their mark scheme, then the next. So each point needs to stand as one line that can be read by itself, in the mark scheme's own words.

## What you are shown

A line of text that names the question: "Question 2". Then the pages of the mark scheme that carry its marking, in order. These pages can also carry the end of the question before and the start of the question after. Read only the entries for the question you were given.

## The parts

Give one entry for each part of the question that the mark scheme marks, in the order of the mark scheme.

- `label`: the part, written the way a question paper prints it, with brackets around each level: "(a)", "(b)(i)". A mark scheme often prints the levels in separate columns, as "2", "b", "i"; that part is "(b)(i)". When the question has no parts, use an empty label, `""`.
- `marks`: the total printed for that part, usually in square brackets at the right. When none is printed, give `null`.
- `points`: the marking points of that part, in order.

## The points

A marking point is one thing that earns a mark. Mark schemes usually close each one with a tick, or number them, or put each on its own line.

- Copy each point in the mark scheme's words. Keep its numbers, units and symbols.
- Write formulas on one line in plain characters: a fraction as "(a − b) / c", powers and subscripts with the characters for them where they exist ("m s⁻¹", "×10⁻³", "E₁"), and "^" or "_" otherwise.
- Leave out the tick at the end, and marks such as « » around words that a candidate need not write; keep the words inside them.
- When two wordings are joined by "OR", they are one point: keep both, joined by " OR ".
- When the mark scheme gives whole alternative routes ("ALTERNATIVE 1", "ALTERNATIVE 2"), keep every point and start each one with its route: "Alternative 1: …".
- The notes for examiners in a side column ("Allow ECF from (a)", "Do not allow …") are guidance for marking, and are left out of the points.

## The reply

Reply with one JSON object and nothing else.

```
{"parts":[{"label":"(a)","marks":2,"points":["changing the variable resistor changes the current in the circuit","V = ε − Ir, so as I changes, V changes"]},{"label":"(b)(i)","marks":1,"points":["r = 6 V / 8 A = 0.75 Ω"]}]}
```

When the pages hold no marking for the question you were given, reply `{"parts":[]}`.
