import { describe, expect, it } from "vitest";
import {
  describeLookList,
  type KeptLine,
  listForLook,
  listLineFilter,
  parseNoticed,
  splitLookAnswer,
} from "../src/app/noticing";

describe("reading what working adds to the list", () => {
  it("reads evidence for lines of the list and a new line", () => {
    const noticed = parseNoticed(
      [
        "seen 2: the mass went in as 250 grams",
        "gone 1: the stretch was turned into metres first.",
        "new: You lay out the method before the numbers.",
        "here: the relation stood in symbols before any value",
      ].join("\n"),
      2,
    );
    expect(noticed.again).toEqual([
      { index: 1, kind: "seen", what: "the mass went in as 250 grams" },
      // What showed a thing is quoted inside a sentence, so its full stop goes.
      { index: 0, kind: "gone", what: "the stretch was turned into metres first" },
    ]);
    expect(noticed.fresh).toEqual([
      {
        text: "You lay out the method before the numbers.",
        what: "the relation stood in symbols before any value",
      },
    ]);
    expect(noticed.unknown).toEqual([]);
  });

  it("reads an answer that adds nothing", () => {
    expect(parseNoticed("", 3)).toEqual({ again: [], fresh: [], number: null, unknown: [] });
    expect(parseNoticed("nothing:", 3)).toEqual({ again: [], fresh: [], number: null, unknown: [] });
  });

  it("sets aside a number that is not on the list and a second line for the same observation", () => {
    const noticed = parseNoticed("seen 4: something\nseen 1: once\ngone 1: twice", 3);
    expect(noticed.again).toEqual([{ index: 0, kind: "seen", what: "once" }]);
    expect(noticed.unknown).toEqual(["seen 4: something", "gone 1: twice"]);
  });

  it("keeps a new line only with what showed it, and two at most", () => {
    const noticed = parseNoticed(
      ["new: One.", "new: Two.", "here: b", "new: Three.", "here: c", "new: Four.", "here: d"].join("\n"),
      0,
    );
    expect(noticed.fresh).toEqual([
      { text: "Two.", what: "b" },
      { text: "Three.", what: "c" },
    ]);
    expect(noticed.unknown).toEqual(["new: One.", "new: Four."]);
  });
});

describe("taking a look's answer apart", () => {
  const answer = [
    "good: The energy balance is the right way in.",
    "try: check the unit on that 85.",
    "note 1: what unit is this?",
    "desk: the unit on the height",
    "seen 1: the height went in as centimetres",
    "new: You lay out the method before the numbers.",
    "here: the balance stood in symbols first",
  ].join("\n");

  it("gives the student's reply without the lines for the list, and those lines read", () => {
    const { reply, noticed } = splitLookAnswer(answer, 1);
    expect(reply).toBe(answer.split("\n").slice(0, 4).join("\n"));
    expect(noticed.again).toEqual([{ index: 0, kind: "seen", what: "the height went in as centimetres" }]);
    expect(noticed.fresh).toHaveLength(1);
  });

  it("leaves an answer without such lines as it is", () => {
    const plain = "complete: Nothing I'd change. It all holds.";
    expect(splitLookAnswer(plain, 0)).toEqual({
      reply: plain,
      noticed: { again: [], fresh: [], number: null, unknown: [] },
    });
  });

  it("passes the reply on as it arrives and holds the lines for the list back, however the answer is cut up", () => {
    const shown = answer.split("\n").slice(0, 4).join("\n");
    for (const size of [1, 2, 3, 5, 7, 11, 40, answer.length]) {
      const filter = listLineFilter();
      let out = "";
      for (let at = 0; at < answer.length; at += size) out += filter.push(answer.slice(at, at + size));
      out += filter.end();
      expect(out.trim(), `pieces of ${size}`).toBe(shown);
    }
  });

  it("passes on lines that only begin like one for the list", () => {
    // "good" and "gone", "note" and "nothing", "seen" as an ordinary word.
    const reply =
      "good: gone are the unit slips.\nnote 2: new here?\ntry: seen this way, the 85 is a height.";
    const filter = listLineFilter();
    let out = "";
    for (const character of reply) out += filter.push(character);
    expect(out + filter.end()).toBe(reply);
  });

  it("shows nothing of an answer that is cut off inside a line for the list", () => {
    const filter = listLineFilter();
    expect(filter.push("complete: Nothing I'd change.\nseen 1") + filter.end()).toBe(
      "complete: Nothing I'd change.\n",
    );
  });
});

describe("the list a look is told of", () => {
  const entry = (question: string, kind: "seen" | "gone", at: number, thisTry = false) => ({
    question,
    kind,
    at,
    thisTry,
    what: `${kind} in ${question}`,
  });
  const rules = { spokenFromQuestions: 2, spokenAtMost: 3 };

  it("says what showed each line, question by question, and where it stayed away", () => {
    const [line] = listForLook(
      [
        {
          text: "Units tend to slip when the numbers go in.",
          fading: false,
          // Two tries at one question count as the one question.
          entries: [
            entry("a", "seen", 1),
            entry("b", "seen", 2),
            entry("a", "seen", 3),
            entry("c", "gone", 4),
          ],
        },
      ],
      rules,
    );
    expect(line).toEqual({
      text: "Units tend to slip when the numbers go in.",
      seen: ["seen in a", "seen in b"],
      gone: 1,
      entered: null,
      spoken: true,
      showedLast: false,
    });
  });

  it("lets the companion speak of a line seen in two questions, and not of one seen in one or one that is fading", () => {
    const lines: KeptLine[] = [
      { text: "Once.", fading: false, entries: [entry("a", "seen", 1)] },
      { text: "Twice.", fading: false, entries: [entry("a", "seen", 1), entry("b", "seen", 2)] },
      { text: "Fading.", fading: true, entries: [entry("a", "seen", 1), entry("b", "seen", 2)] },
    ];
    expect(listForLook(lines, rules).map((line) => line.spoken)).toEqual([false, true, false]);
  });

  it("lets it speak of the three most lately seen when more could be spoken of", () => {
    const lines: KeptLine[] = [10, 40, 20, 30].map((at) => ({
      text: `Seen at ${at}.`,
      fading: false,
      entries: [entry("a", "seen", 1), entry("b", "seen", at)],
    }));
    expect(listForLook(lines, rules).map((line) => line.spoken)).toEqual([false, true, true, true]);
  });

  it("knows a line that showed the last time from one that has stayed away since", () => {
    const showed = { text: "A.", fading: false, entries: [entry("a", "seen", 1), entry("b", "seen", 2)] };
    const away = { text: "B.", fading: false, entries: [...showed.entries, entry("c", "gone", 3)] };
    const back = { text: "C.", fading: false, entries: [...away.entries, entry("d", "seen", 4)] };
    expect(listForLook([showed, away, back], rules).map((line) => line.showedLast)).toEqual([
      true,
      false,
      true,
    ]);
  });

  it("says which entry the try that is being looked at already has", () => {
    const lines: KeptLine[] = [
      { text: "A.", fading: false, entries: [entry("a", "seen", 1), entry("b", "seen", 2, true)] },
      { text: "B.", fading: false, entries: [entry("a", "seen", 1), entry("b", "gone", 2, true)] },
      { text: "C.", fading: false, entries: [entry("a", "seen", 1)] },
    ];
    expect(listForLook(lines, rules).map((line) => line.entered)).toEqual(["seen", "gone", null]);
  });

  it("writes the list out with its marks", () => {
    expect(describeLookList([])).toBe(
      "Your list about this student is empty: you have noticed nothing about them yet.",
    );
    const text = describeLookList([
      {
        text: "Units tend to slip when the numbers go in.",
        seen: ["the 85 went in as centimetres", "the mass went in as 250 grams"],
        gone: 1,
        entered: null,
        spoken: true,
        showedLast: true,
      },
      {
        text: "You sometimes leave the unit off your final answer.",
        seen: ["the speed was written as 17"],
        gone: 0,
        entered: "gone",
        spoken: false,
        showedLast: false,
      },
    ]);
    expect(text).toBe(
      [
        "Your list about this student, as it stands:",
        "1. Units tend to slip when the numbers go in. Seen in 2 questions: the 85 went in as centimetres; the mass went in as 250 grams. Had its chance and did not show in 1 question. You can speak of this one. It showed the last time it had its chance.",
        "2. You sometimes leave the unit off your final answer. Seen in 1 question: the speed was written as 17. This try is entered as not shown.",
      ].join("\n"),
    );
  });
});
