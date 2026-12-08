import { describe, expect, it } from "vitest";
import instructions from "../../companion/cutting.md?raw";
import { cutRequest, parseCut } from "../src/app/cut";

/** The example reply printed in the instruction file. */
function exampleReply(): string {
  const line = instructions.split("\n").find((text) => text.startsWith('{"questions":[{'));
  if (!line) throw new Error("companion/cutting.md has no example reply.");
  return line;
}

describe("what the model is sent to cut a paper", () => {
  it("names each page before its image, in order", () => {
    const page = { mediaType: "image/jpeg" as const, data: new Uint8Array([1]) };
    const request = cutRequest("the instructions", [page, page]);
    expect(request.system).toBe("the instructions");
    expect(request.content.map((part) => (part.type === "text" ? part.text : "image"))).toEqual([
      "Page 1:",
      "image",
      "Page 2:",
      "image",
    ]);
  });
});

describe("reading the model's cut", () => {
  it("reads the example in the instruction file", () => {
    const cut = parseCut(exampleReply(), 3);
    expect(cut).toEqual({
      dropped: 0,
      questions: [
        {
          number: "1",
          words: "A ball is thrown horizontally from",
          marks: 6,
          strips: [
            { page: 2, from: 9, to: 88 },
            { page: 3, from: 7, to: 41 },
          ],
          unsure: false,
        },
        {
          number: "2",
          words: "A gas is held in a",
          marks: 8,
          strips: [{ page: 3, from: 44, to: 90 }],
          unsure: false,
        },
      ],
    });
  });

  it("reads a reply wrapped in a code fence", () => {
    const cut = parseCut(`\`\`\`json\n${exampleReply()}\n\`\`\``, 3);
    expect(cut?.questions).toHaveLength(2);
  });

  it("takes a number given as a number, drops its full stop, and keeps the unsure mark", () => {
    const cut = parseCut(
      JSON.stringify({
        questions: [
          { number: 4, words: "A block", marks: null, strips: [{ page: 1, from: 10, to: 40 }] },
          { number: "5.", words: "A student", strips: [{ page: 1, from: 42, to: 90 }], unsure: true },
        ],
      }),
      1,
    );
    expect(cut?.questions.map((question) => [question.number, question.marks, question.unsure])).toEqual([
      ["4", null, false],
      ["5", null, true],
    ]);
  });

  it("leaves out strips on pages that do not exist and counts a question with none left", () => {
    const cut = parseCut(
      JSON.stringify({
        questions: [
          {
            number: "1",
            words: "",
            marks: 3,
            strips: [
              { page: 1, from: 10, to: 40 },
              { page: 9, from: 0, to: 50 },
            ],
          },
          { number: "2", words: "", marks: 3, strips: [{ page: 9, from: 0, to: 50 }] },
          { number: "3", words: "", marks: 3, strips: [{ page: 1, from: 60, to: 50 }] },
        ],
      }),
      2,
    );
    expect(cut?.dropped).toBe(2);
    expect(cut?.questions).toHaveLength(1);
    expect(cut?.questions[0]?.strips).toEqual([{ page: 1, from: 10, to: 40 }]);
  });

  it("pulls a strip that runs past the ruler back onto the page", () => {
    const cut = parseCut(
      JSON.stringify({ questions: [{ number: "1", words: "", strips: [{ page: 1, from: -2, to: 104 }] }] }),
      1,
    );
    expect(cut?.questions[0]?.strips).toEqual([{ page: 1, from: 0, to: 100 }]);
  });

  it("reads a paper with no question on it", () => {
    expect(parseCut('{"questions":[]}', 4)).toEqual({ questions: [], dropped: 0 });
  });

  it("returns null for anything that is not the JSON object asked for", () => {
    expect(parseCut("I found nine questions.", 4)).toBeNull();
    expect(parseCut('{"questions": "nine"}', 4)).toBeNull();
    expect(parseCut('{"questions":[', 4)).toBeNull();
  });
});
