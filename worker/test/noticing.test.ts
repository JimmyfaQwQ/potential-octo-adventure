import { describe, expect, it } from "vitest";
import { noticingRequest, parseNoticed } from "../src/app/noticing";

describe("reading what a try adds to the list", () => {
  it("reads evidence for lines of the list and a new line", () => {
    const noticed = parseNoticed(
      [
        "seen 2: the mass went in as 250 grams",
        "gone 1: the stretch was turned into metres first",
        "new: You lay out the method before the numbers.",
        "here: the relation stood in symbols before any value",
      ].join("\n"),
      2,
    );
    expect(noticed.again).toEqual([
      { index: 1, kind: "seen", what: "the mass went in as 250 grams" },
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

  it("reads a reply that adds nothing", () => {
    expect(parseNoticed("nothing:", 3)).toEqual({ again: [], fresh: [], unknown: [] });
  });

  it("sets aside a number that is not on the list and a second line for the same observation", () => {
    const noticed = parseNoticed("seen 4: something\nseen 1: once\ngone 1: twice", 3);
    expect(noticed.again).toEqual([{ index: 0, kind: "seen", what: "once" }]);
    expect(noticed.unknown).toEqual(["seen 4: something", "gone 1: twice"]);
  });

  it("keeps a new line only with what showed it, and two at most", () => {
    const noticed = parseNoticed(
      [
        "new: One.",
        "new: Two.",
        "here: b",
        "new: Three.",
        "here: c",
        "new: Four.",
        "here: d",
        "anything else",
      ].join("\n"),
      0,
    );
    expect(noticed.fresh).toEqual([
      { text: "Two.", what: "b" },
      { text: "Three.", what: "c" },
    ]);
    expect(noticed.unknown).toEqual(["new: One.", "new: Four.", "anything else"]);
  });
});

describe("what the model is sent", () => {
  const noticed = {
    title: "Kinetic energy of a ball",
    parts: [],
    when: "5 November",
    tryNumber: 1,
    replies: ["good: A.\nnote 2: here\ntry: b.\ndesk: the unit on the mass", "complete: Nothing I'd change."],
    ending: "nothing_to_change" as const,
  };

  it("tells of an empty list and of the try, without the notes and the desk line", () => {
    const request = noticingRequest("the instructions", [], noticed);
    expect(request.system).toBe("the instructions");
    expect(request.content).toHaveLength(1);
    const words = request.content[0]?.type === "text" ? request.content[0].text : "";
    expect(words).toContain("The list is empty");
    expect(words).toContain("Question: Kinetic energy of a ball");
    expect(words).toContain("Look 1:\ngood: A.\ntry: b.\nLook 2:\ncomplete: Nothing I'd change.");
    expect(words).not.toContain("note 2");
    expect(words).not.toContain("desk:");
  });

  it("numbers the list and says what showed each line", () => {
    const request = noticingRequest(
      "x",
      [
        {
          text: "Units tend to slip when the numbers go in.",
          seen: ["the 85 went in as centimetres", "250 g"],
          gone: 1,
        },
      ],
      { ...noticed, tryNumber: 2 },
    );
    const words = request.content[0]?.type === "text" ? request.content[0].text : "";
    expect(words).toContain(
      "1. Units tend to slip when the numbers go in. Seen in 2 questions: the 85 went in as centimetres; 250 g. Had its chance and did not show in 1 question.",
    );
    expect(words).toContain("It was try number 2 at this question");
  });
});
