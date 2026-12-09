import { describe, expect, it } from "vitest";
import cutting from "../../companion/scheme-cutting.md?raw";
import instructions from "../../companion/scheme-points.md?raw";
import { parseCut } from "../src/app/cut";
import { parsePoints, pointsRequest } from "../src/app/scheme";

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
