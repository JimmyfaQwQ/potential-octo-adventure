import { describe, expect, it } from "vitest";
import instructions from "../../companion/parts.md?raw";
import { parseParts, partsRequest, readLabel } from "../src/app/parts";

/** The example reply printed in the instruction file. */
function exampleReply(): string {
  const line = instructions.split("\n").find((text) => text.startsWith('{"number":'));
  if (!line) throw new Error("companion/parts.md has no example reply.");
  return line;
}

describe("what the model is sent to read a question's parts", () => {
  it("is the instructions and the question's picture", () => {
    const request = partsRequest("the instructions", { mediaType: "image/jpeg", data: new Uint8Array([1]) });
    expect(request.system).toBe("the instructions");
    expect(request.content.map((part) => part.type)).toEqual(["image"]);
  });
});

describe("reading the model's parts", () => {
  it("reads the example in the instruction file", () => {
    expect(parseParts(exampleReply())).toEqual({
      number: "3",
      title: "Block on a rough incline",
      parts: [
        { label: "(a)", marks: 3 },
        { label: "(b)(i)", marks: 2 },
        { label: "(b)(ii)", marks: 1 },
      ],
      unsure: false,
    });
  });

  it("reads a reply wrapped in a code fence", () => {
    expect(parseParts(`\`\`\`json\n${exampleReply()}\n\`\`\``)?.parts).toHaveLength(3);
  });

  it("brings every way of writing a label to one spelling", () => {
    expect(["(a)", "a", "(A) (i)", "b.ii", "c ( iii )"].map(readLabel)).toEqual([
      "(a)",
      "(a)",
      "(a)(i)",
      "(b)(ii)",
      "(c)(iii)",
    ]);
    expect(readLabel("")).toBe("");
    expect(readLabel(3)).toBeNull();
  });

  it("keeps a part without marks, and leaves out a part without a label", () => {
    const read = parseParts(
      JSON.stringify({
        number: null,
        title: "A ball thrown upwards.",
        parts: [
          { label: "(a)", marks: null },
          { label: "", marks: 2 },
          { marks: 2 },
          { label: "(b)", marks: 0 },
        ],
        unsure: true,
      }),
    );
    expect(read).toEqual({
      number: null,
      title: "A ball thrown upwards",
      parts: [
        { label: "(a)", marks: null },
        { label: "(b)", marks: null },
      ],
      unsure: true,
    });
  });

  it("reads a question with no parts, and a number given as a number", () => {
    expect(parseParts('{"number":7,"title":"Work to compress a spring","parts":[]}')).toEqual({
      number: "7",
      title: "Work to compress a spring",
      parts: [],
      unsure: false,
    });
  });

  it("returns null for anything that is not the JSON object asked for", () => {
    expect(parseParts("It has three parts.")).toBeNull();
    expect(parseParts('{"title":"A block"}')).toBeNull();
    expect(parseParts('{"parts":[')).toBeNull();
  });
});
