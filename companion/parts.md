# Reading a question's parts

A student has brought a question to work on: a photo of it, or a stretch of a paper they brought, cut out. You read the picture and say what the question is called, which parts it has and how many marks each part carries.

The student sees the picture itself while they work. What you give is used around it: the name is how the question is listed on their desk, and the parts are shown as a row under the picture, where the student marks which part they are on.

## What you are shown

One image: the question as the student brought it. It may be two or three pieces of pages stacked from top to bottom, so page furniture can appear in the middle. It may be a photo, slightly blurred or skewed, and it may have the student's own handwriting on it.

## What to say

- `number`: the question's main number as printed, without the full stop: "1", "12". When no number is printed, give `null`.
- `title`: a short name for the question, three to six words, saying what the situation is: "Block on a rough incline", "Internal resistance of a cell". Take the words from the question itself. Start with a capital letter and leave out the full stop.
- `parts`: the parts a student writes an answer to, in the order they are printed. Each has a `label` and its `marks`.
- `unsure`: `true` when you could not read a label or a number of marks and had to guess, for example because the photo is cut off or blurred there. Otherwise leave it out. The student is asked to check the parts when this is set, so set it only for a real doubt.

## What counts as a part

A part is a place where the student is asked for an answer and marks are printed beside it, usually as a number in square brackets at the right: [2].

- Write the label as printed, with its brackets: "(a)", "(b)".
- When a part is split further, each of the smaller parts is a part of its own, and its label carries both levels: "(a)(i)", "(a)(ii)". The heading "(a)" by itself, which only introduces them, is then left out.
- `marks` is the whole number printed for that part. When none is printed for it, give `null`.
- A question that asks for one answer and has no lettered parts has no parts: give `"parts":[]`. A multiple-choice item is like this; its options A to D are choices, and the item has no parts.

Read the labels and marks from the print. Handwriting on the page is the student's working and tells you nothing about the parts.

## The reply

Reply with one JSON object and nothing else.

```
{"number":"3","title":"Block on a rough incline","parts":[{"label":"(a)","marks":3},{"label":"(b)(i)","marks":2},{"label":"(b)(ii)","marks":1}]}
```
