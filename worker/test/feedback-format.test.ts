import { describe, expect, it } from "vitest";
import instructions from "../../companion/instructions.md?raw";
import { FAKE_SCRIPTS, fakeAboutPhotos } from "../src/adapters/model/fake";
import {
  ANSWER_ONLY_REPLY,
  aboutYouOf,
  checkFeedback,
  comparisonOf,
  deskOf,
  directionsOf,
  EMPTY_REPLY,
  MORE_REPLY,
  parseFeedback,
  sentencesOf,
  shapeOf,
} from "../src/app/feedback-format";

const ANSWER_ONLY =
  "I can only see your answer on this page. I look at the working that leads to an answer, so write a line on how you got there and I'll look at that.";

const direction = [
  "good: You wrote the energy balance before touching the numbers.",
  "note 3: balance first, numbers after",
  "try: check the unit on that 85.",
  "note 1: what unit is this?",
  "desk: the unit on the height",
].join("\n");

describe("reading the companion's answer", () => {
  it("reads a good/try reply with its notes", () => {
    const parsed = parseFeedback(direction);
    expect(parsed.unknown).toEqual([]);
    expect(parsed.lines).toEqual([
      { tag: "good", text: "You wrote the energy balance before touching the numbers." },
      { tag: "note", line: 3, text: "balance first, numbers after" },
      { tag: "try", text: "check the unit on that 85." },
      { tag: "note", line: 1, text: "what unit is this?" },
      { tag: "desk", text: "the unit on the height" },
    ]);
    expect(shapeOf(parsed)).toBe("direction");
    expect(checkFeedback(direction, 3)).toEqual([]);
  });

  it("takes the few words for the desk from a reply, and nothing from a reply without them", () => {
    expect(deskOf(parseFeedback(direction).lines)).toBe("the unit on the height");
    // A full stop the model added is left off: the desk shows a phrase.
    expect(deskOf(parseFeedback("good: Fine.\ntry: check it.\ndesk: the sign of W.").lines)).toBe(
      "the sign of W",
    );
    expect(deskOf(parseFeedback("good: Fine.\ntry: check it.").lines)).toBeNull();
    expect(deskOf(parseFeedback("complete: Nothing I'd change.").lines)).toBeNull();
  });

  it("reads the other replies", () => {
    expect(shapeOf(parseFeedback("complete: Nothing I'd change. The units carry through."))).toBe("complete");
    expect(shapeOf(parseFeedback("unclear: In your second line, is the speed 3.2 or 32?"))).toBe("unclear");
    expect(shapeOf(parseFeedback("empty: I can't see any working on this page yet."))).toBe("empty");
    expect(shapeOf(parseFeedback(`answer_only: ${ANSWER_ONLY}`))).toBe("answer_only");
    // Nothing may come with it.
    expect(shapeOf(parseFeedback(`answer_only: ${ANSWER_ONLY}\ntry: look at the units.`))).toBeNull();
    expect(shapeOf(parseFeedback("safety:"))).toBe("safety");
    expect(checkFeedback("safety:")).toEqual([]);
  });

  it("accepts every script of the fake model", () => {
    for (const [name, lines] of Object.entries(FAKE_SCRIPTS)) {
      if (name === "fail") continue; // cut off on purpose
      expect(checkFeedback(lines.join("\n"), 4), name).toEqual([]);
    }
  });
});

describe("checking the form of an answer", () => {
  const messages = (answer: string, working?: number | { photos: number }) =>
    checkFeedback(answer, working).map((problem) => `${problem.kind}: ${problem.message}`);
  /** What ends a reply with try lines. */
  const desk = "desk: the unit on the height";

  it("wants one short phrase for the desk, last, in a reply with things to look at", () => {
    const reply = "good: You listed the givens.\ntry: check the unit.";
    expect(messages(`${reply}\n${desk}`)).toEqual([]);
    expect(messages(reply)).toEqual(["form: A reply with try lines ends with a desk line."]);
    expect(messages(`good: You listed the givens.\n${desk}\ntry: check the unit.`)).toEqual([
      "form: The desk line is the last line.",
    ]);
    expect(messages(`${reply}\n${desk}\n${desk}`)).toContain(
      "form: There are 2 desk lines; a reply has one.",
    );
    expect(messages(`${reply}\ndesk: Check the unit on the height.`)).toEqual([
      "form: The desk line must start with a lower-case letter: it follows “To look at:”.",
      "form: The desk line is a phrase: it ends without a full stop or a question mark.",
    ]);
    expect(messages(`${reply}\ndesk: the unit that goes with the height in your first line`)).toEqual([
      "form: The desk line has 11 words; the limit is 8.",
    ]);
    // It goes with a reply; it does not make it another kind of reply, and it has no place after "Nothing I'd change".
    expect(shapeOf(parseFeedback(`complete: Nothing I'd change.\n${desk}`))).toBe("complete");
    expect(messages(`complete: Nothing I'd change.\n${desk}`)).toEqual([
      "form: A desk line is only for a reply with try lines.",
    ]);
  });

  it("flags text outside the tags and replies that are not one of the shapes", () => {
    expect(messages("Sure. Here is my feedback.\ngood: You drew the diagram first.")).toEqual([
      'form: A line has no known tag: "Sure. Here is my feedback."',
      "form: The tags do not make one of the allowed replies (found: good).",
    ]);
  });

  it("takes several things to look at, each with the part it belongs to and its own notes", () => {
    const answer = [
      "good: You wrote the relation in symbols first.",
      "note 2: symbols before numbers",
      "try (a): the axes are distance and time.",
      "note 1: what do these two axes give?",
      "try (b)(ii): check how the power of ten is written.",
      "note 3: where does the 5 belong?",
      "note 4: and here",
      "try: your last line has no unit.",
      "desk: what the gradient stands for in (a)",
    ].join("\n");
    const parsed = parseFeedback(answer);
    expect(parsed.unknown).toEqual([]);
    expect(shapeOf(parsed)).toBe("direction");
    expect(messages(answer)).toEqual([]);
    // A note belongs to the line it comes after; the one after `good:` is nobody's direction.
    expect(directionsOf(parsed.lines)).toEqual([
      {
        number: 1,
        part: "(a)",
        text: "the axes are distance and time.",
        notes: [{ line: 1, text: "what do these two axes give?" }],
      },
      {
        number: 2,
        part: "(b)(ii)",
        text: "check how the power of ten is written.",
        notes: [
          { line: 3, text: "where does the 5 belong?" },
          { line: 4, text: "and here" },
        ],
      },
      { number: 3, text: "your last line has no unit.", notes: [] },
    ]);
  });

  it("holds several things to one short sentence each, and to four at most", () => {
    const long =
      "check the unit on that value and then go through each of the lines after it to see what the change does to them one by one";
    // On its own a direction has room for forty words; among several, twenty-five.
    expect(messages(`good: You listed the givens.\ntry: ${long}.\n${desk}`)).toEqual([]);
    expect(
      messages(`good: You listed the givens.\ntry: ${long}.\ntry: check the sign.\n${desk}`)[0],
    ).toContain("the limit is 25");

    const five = [
      "good: You listed the givens.",
      ...Array.from({ length: 5 }, (_, i) => `try: check line ${i + 1}.`),
    ];
    expect(shapeOf(parseFeedback(five.join("\n")))).toBeNull();
    expect(messages(five.join("\n"))).toContain("form: There are 5 try lines; at most 4 are allowed.");
  });

  it("lets a reply say there is more only after four things, and only in the fixed words", () => {
    const four = [
      "good: You listed the givens.",
      ...Array.from({ length: 4 }, (_, i) => `try: check line ${i + 1}.`),
    ];
    const more = "more: There is more to look at after these.";
    expect(messages([...four, more, desk].join("\n"))).toEqual([]);
    expect(messages([...four, "more: And two other things.", desk].join("\n"))[0]).toContain(
      "must read exactly",
    );
    expect(messages([...four.slice(0, 3), more].join("\n"))).toContain(
      "form: The more line is only for a reply that already has 4 try lines.",
    );
    expect(shapeOf(parseFeedback(more))).toBeNull();
  });

  it("flags line numbers on a photo, notes on missing lines, and too many notes", () => {
    expect(messages(direction, { photos: 1 })).toContain(
      "form: A note gives a printed line number for photographed working.",
    );
    expect(messages(direction, 2)).toContain(
      "form: A note points at line 3, which is not printed on the page.",
    );
    const seven = Array.from({ length: 5 }, () => "note 2: one more").join("\n");
    expect(messages(`${direction}\n${seven}`, 3)).toContain(
      "form: There are 7 notes; at most 6 are allowed.",
    );
  });

  it("flags a line over its word limit and the fixed sentences", () => {
    const long = `good: ${"word ".repeat(31).trim()}\ntry: check the unit.`;
    expect(messages(long)).toContain("form: The good line has 31 words; the limit is 30.");
    expect(messages("complete: All good.")).toContain(
      'form: The complete line must start with "Nothing I\'d change."',
    );
    // The sentence for a page with only an answer is fixed, so its wording cannot hint at a verdict.
    expect(messages(`answer_only: ${ANSWER_ONLY}`)).toEqual([]);
    expect(messages("answer_only: That looks right to me.")[0]).toContain("must read exactly");
    expect(messages("empty: Nothing here.")).toContain(
      "form: The empty line must read exactly: I can't see any working on this page yet.",
    );
    expect(messages("good: You listed the givens.\ntry: Check the unit.")).toContain(
      "form: The try line must start with a lower-case letter: it follows “One thing to try:”.",
    );
  });

  it("sends marks to a person instead of deciding itself, and leaves encouragement alone", () => {
    const answer = `good: Great start, that is correct so far!\ntry: this is worth 2/3 at the moment.\n${desk}`;
    expect(messages(answer)).toEqual(['review: Possible mark or score: "2/3" in the try line.']);
  });

  it("lets a verdict with its reason through", () => {
    expect(
      messages(
        `good: Your first line is right: the height is in metres.\ntry: check the sign in your last line.\n${desk}`,
      ),
    ).toEqual([]);
  });

  it("flags ticks", () => {
    expect(messages(`good: You listed the givens.\ntry: check the unit ✓\n${desk}`)).toEqual([
      "form: The try line has a tick, a cross or an emoji.",
    ]);
  });
});

describe("notes on photographed working", () => {
  const onPhotos = [
    "good: You wrote the energy balance before touching the numbers.",
    "try: check the unit on that 85.",
    "note 2 18 62: what unit is this?",
    "desk: the unit on the height",
  ].join("\n");

  it("reads the page and the two ruler marks of a note", () => {
    expect(parseFeedback(onPhotos).lines[2]).toEqual({
      tag: "note",
      line: 0,
      text: "what unit is this?",
      spot: { page: 2, y: 18, x: 62 },
    });
    expect(directionsOf(parseFeedback(onPhotos).lines)[0]?.notes).toEqual([
      { line: 0, text: "what unit is this?", spot: { page: 2, y: 18, x: 62 } },
    ]);
    expect(shapeOf(parseFeedback(onPhotos))).toBe("direction");
  });

  it("reads two numbers as the marks on the first page", () => {
    expect(parseFeedback("complete: Nothing I'd change.\nnote 46 47: clear all the way").lines[1]).toEqual({
      tag: "note",
      line: 0,
      text: "clear all the way",
      spot: { page: 1, y: 46, x: 47 },
    });
  });

  it("checks that a note points at a photo that is there, inside the rulers", () => {
    const messages = (answer: string, working: number | { photos: number }) =>
      checkFeedback(answer, working).map((problem) => problem.message);
    expect(messages(onPhotos, { photos: 2 })).toEqual([]);
    expect(messages(onPhotos, { photos: 1 })).toEqual([
      "A note points at page 2, which is not among the photos.",
    ]);
    expect(messages(onPhotos.replace("18 62", "118 62"), { photos: 2 })).toEqual([
      "A note gives the marks 118 and 62; the rulers end at 100.",
    ]);
    expect(messages(onPhotos.replace("note 2 18 62", "note 1"), { photos: 2 })).toEqual([
      "A note gives a printed line number for photographed working.",
    ]);
    expect(messages(onPhotos, 3)).toEqual(["A note gives ruler marks for a page written on screen."]);
  });

  it("is what the fake model writes when the working is photographed", () => {
    for (const [name, lines] of Object.entries(FAKE_SCRIPTS)) {
      if (name === "fail") continue;
      expect(checkFeedback(fakeAboutPhotos(lines).join("\n"), { photos: 1 }), name).toEqual([]);
    }
  });
});

describe("the companion's fixed sentences", () => {
  // The model is told to say them word for word, and the checker compares
  // against its own copy, so the two files have to hold the same words.
  it("are the same in the instruction file as in the checker", () => {
    for (const sentence of [EMPTY_REPLY, ANSWER_ONLY_REPLY, MORE_REPLY]) {
      expect(instructions).toContain(sentence);
    }
  });
});

describe("the line about an earlier try", () => {
  const reply = [
    "last_time: On Tuesday the 85 went in as centimetres. This time you turned it into metres first.",
    "complete: Nothing I'd change. The balance has both energies in joules.",
    "note 4: clear all the way down",
  ].join("\n");

  it("goes with a reply without changing which kind it is", () => {
    const parsed = parseFeedback(reply);
    expect(parsed.unknown).toEqual([]);
    expect(shapeOf(parsed)).toBe("complete");
    expect(comparisonOf(parsed.lines)).toContain("On Tuesday the 85");
    expect(checkFeedback(reply, 4, true)).toEqual([]);
  });

  it("is the first line, once, with feedback, and only when there was an earlier try", () => {
    const messages = (answer: string, earlier?: boolean) =>
      checkFeedback(answer, 4, earlier).map((problem) => problem.message);
    const [compared, complete] = reply.split("\n") as [string, string];
    expect(messages(`${complete}\n${compared}`)).toContain("The last_time line is the first line.");
    expect(messages(`${compared}\n${compared}\n${complete}`)[0]).toContain("at most one");
    expect(messages(`${compared}\nunclear: Is that a 3 or an 8?`)).toContain(
      "A last_time line is only for a reply with feedback on the new try.",
    );
    expect(messages(reply, false)).toContain(
      "A last_time line is only for a request that holds an earlier try.",
    );
  });

  it("is left out, with the notes, when a reply is told again beside a try that is put away", () => {
    expect(sentencesOf(`${reply}\ndesk: nothing`)).toBe(
      "complete: Nothing I'd change. The balance has both energies in joules.",
    );
  });
});

describe("the line about the student", () => {
  const reply = [
    "last_time: On Tuesday the 85 went in as centimetres. This time you turned it into metres first.",
    "complete: Nothing I'd change. The balance has both energies in joules.",
    "note 4: clear all the way down",
    "about_you: Units used to go wrong for you. Not lately.",
  ].join("\n");

  it("goes with a reply without changing which kind it is", () => {
    const parsed = parseFeedback(reply);
    expect(parsed.unknown).toEqual([]);
    expect(shapeOf(parsed)).toBe("complete");
    expect(aboutYouOf(parsed.lines)).toBe("Units used to go wrong for you. Not lately.");
    expect(checkFeedback(reply, 4, true, true)).toEqual([]);
    expect(aboutYouOf(parseFeedback("complete: Nothing I'd change.").lines)).toBeNull();
  });

  it("comes after the sentences about the working, and before the line for the desk", () => {
    const direction = [
      "good: The balance is the right way in.",
      "try: check the unit on that 85.",
      "note 1: what unit is this?",
      "about_you: You reach for energy first, and it fits here.",
      "desk: the unit on the height",
    ].join("\n");
    expect(shapeOf(parseFeedback(direction))).toBe("direction");
    expect(checkFeedback(direction, 4, false, true)).toEqual([]);
  });

  it("is there once, with feedback, after it, and only when the request held what is known", () => {
    const messages = (answer: string, known?: boolean) =>
      checkFeedback(answer, 4, true, known).map((problem) => problem.message);
    const [compared, complete, note, about] = reply.split("\n") as [string, string, string, string];
    expect(messages(`${compared}\n${about}\n${complete}\n${note}`)).toContain(
      "The about_you line comes after the sentences about the working.",
    );
    expect(messages(`${reply}\n${about}`)[0]).toContain("at most one");
    expect(messages(`unclear: Is that a 3 or an 8?\n${about}`)).toContain(
      "An about_you line is only for a reply with feedback on the working.",
    );
    expect(messages(reply, false)).toContain(
      "An about_you line is only for a request that holds what you have noticed about the student.",
    );
  });

  it("is left out when a reply is told again beside a try that is put away", () => {
    expect(sentencesOf(reply)).toBe("complete: Nothing I'd change. The balance has both energies in joules.");
  });
});
