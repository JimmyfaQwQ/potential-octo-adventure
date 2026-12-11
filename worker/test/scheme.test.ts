import { describe, expect, it } from "vitest";
import cutting from "../../companion/scheme-cutting.md?raw";
import instructions from "../../companion/scheme-points.md?raw";
import { parseCut } from "../src/app/cut";
import { matchScheme, parsePoints, pointsRequest } from "../src/app/scheme";

/** The example reply printed in an instruction file. */
function exampleReply(file: string, start: string): string {
  const line = file.split("\n").find((text) => text.startsWith(start));
  if (!line) throw new Error("The instruction file has no example reply.");
  return line;
}

describe("finding each question in a mark scheme", () => {
  it("replies in the shape the paper's cut is read with", () => {
    const cut = parseCut(exampleReply(cutting, '{"questions":[{'), 4);
    expect(cut?.dropped).toBe(0);
    expect(cut?.questions.map((question) => [question.number, question.strips.length])).toEqual([
      ["1", 2],
      ["2", 1],
    ]);
  });
});

describe("what the model is sent to read a question's marking points", () => {
  it("names the question, then shows its pages in order", () => {
    const page = { mediaType: "image/jpeg" as const, data: new Uint8Array([1]) };
    const request = pointsRequest("the instructions", "2", [page, page]);
    expect(request.system).toBe("the instructions");
    expect(request.content.map((part) => (part.type === "text" ? part.text : "image"))).toEqual([
      "Question 2",
      "image",
      "image",
    ]);
  });
});

describe("reading the model's marking points", () => {
  it("reads the example in the instruction file", () => {
    expect(parsePoints(exampleReply(instructions, '{"parts":[{'))).toEqual([
      {
        label: "(a)",
        marks: 2,
        points: [
          "changing the variable resistor changes the current in the circuit",
          "V = ε − Ir, so as I changes, V changes",
        ],
      },
      { label: "(b)(i)", marks: 1, points: ["r = 6 V / 8 A = 0.75 Ω"] },
    ]);
  });

  it("spells a label the way a question's parts are spelt", () => {
    const parts = parsePoints('{"parts":[{"label":"b ii","marks":1,"points":["24.7 V"]}]}');
    expect(parts?.[0]?.label).toBe("(b)(ii)");
  });

  it("keeps a question without parts under an empty label", () => {
    expect(parsePoints('{"parts":[{"label":"","marks":1,"points":["C"]}]}')).toEqual([
      { label: "", marks: 1, points: ["C"] },
    ]);
  });

  it("leaves out empty points, and a part with none left", () => {
    const parts = parsePoints(
      JSON.stringify({
        parts: [
          { label: "(a)", marks: 2, points: ["  use of F = ma  ", "", 4] },
          { label: "(b)", marks: 1, points: [] },
          { label: "(c)", marks: 1 },
        ],
      }),
    );
    expect(parts).toEqual([{ label: "(a)", marks: 2, points: ["use of F = ma"] }]);
  });

  it("reads pages with no marking for the question", () => {
    expect(parsePoints('{"parts":[]}')).toEqual([]);
  });

  it("returns null for anything that is not the JSON object asked for", () => {
    expect(parsePoints("Two parts, five points.")).toBeNull();
    expect(parsePoints('{"parts":"five"}')).toBeNull();
  });
});

describe("giving each question its piece of a mark scheme", () => {
  const strip = (page: number) => [{ page, from: 10, to: 90 }];
  const found = [
    { number: "1", strips: strip(1) },
    { number: "2", strips: strip(2) },
    { number: "3", strips: strip(3) },
  ];

  it("matches by the number printed on both, however each writes it", () => {
    const matched = matchScheme(
      found,
      [
        { id: "x", number: "Q2." },
        { id: "y", number: " 3 " },
        { id: "z", number: "7" },
      ],
      false,
    );
    expect([...matched]).toEqual([
      ["x", { number: "2", strips: strip(2) }],
      ["y", { number: "3", strips: strip(3) }],
    ]);
  });

  it("gives two questions with one number the entries in order, and joins two entries for one question", () => {
    const twice = [
      { number: "1", strips: strip(1) },
      { number: "1", strips: strip(2) },
      { number: "1", strips: strip(3) },
    ];
    const matched = matchScheme(
      twice,
      [
        { id: "a", number: "1" },
        { id: "b", number: "1" },
      ],
      false,
    );
    expect(matched.get("a")?.strips).toEqual(strip(1));
    expect(matched.get("b")?.strips).toEqual([...strip(2), ...strip(3)]);
  });

  it("takes the one marking on the pages for a question brought alone, whatever its number", () => {
    const one = [{ number: "5", strips: strip(1) }];
    expect([...matchScheme(one, [{ id: "q", number: null }], true)]).toEqual([
      ["q", { number: "5", strips: strip(1) }],
    ]);
    // Several markings and no number to go by: none is taken.
    expect(matchScheme(found, [{ id: "q", number: null }], true).size).toBe(0);
    // For a paper, a single entry with another number is not its question's.
    expect(matchScheme(one, [{ id: "q", number: "2" }], false).size).toBe(0);
  });
});
