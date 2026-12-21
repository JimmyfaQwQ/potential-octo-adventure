import { describe, expect, it } from "vitest";
import instructions from "../../companion/parts.md?raw";
import { parseParts, partsRequest, readLabel, SYLLABUS_HEADING } from "../src/app/parts";
import { topicOfPart } from "../src/app/question-topics";
import { SYLLABUS } from "../src/syllabus";

/** The example reply printed in the instruction file. */
function exampleReply(): string {
  const line = instructions.split("\n").find((text) => text.startsWith('{"number":'));
  if (!line) throw new Error("companion/parts.md has no example reply.");
  return line;
}

describe("what the model is sent to read a question's parts", () => {
  it("is the instructions, the syllabus after them, and the question's picture", () => {
    const request = partsRequest(
      "the instructions",
      { mediaType: "image/jpeg", data: new Uint8Array([1]) },
      SYLLABUS,
    );
    expect(request.system.startsWith(`the instructions\n\n${SYLLABUS_HEADING}\n\n`)).toBe(true);
    expect(request.system).toContain(
      "- forces-and-momentum: Forces and momentum\n  - newtons-laws: Newton's laws\n",
    );
    expect(request.system).toContain("- relativity: Relativity (higher level only)");
    expect(request.content.map((part) => part.type)).toEqual(["image"]);
  });
});

describe("reading the model's parts", () => {
  it("reads the example in the instruction file", () => {
    expect(parseParts(exampleReply(), SYLLABUS)).toEqual({
      number: "3",
      title: "Block on a rough incline",
      parts: [
        { label: "(a)", marks: 3 },
        { label: "(b)(i)", marks: 2 },
        { label: "(b)(ii)", marks: 1 },
      ],
      unsure: false,
      // The ids in the example are ones the syllabus has, so the model is shown a reply it can give.
      topics: { "(a)": "newtons-laws", "(b)(i)": "newtons-laws", "(b)(ii)": "work-energy-and-power" },
    });
  });

  it("reads a reply wrapped in a code fence", () => {
    expect(parseParts(`\`\`\`json\n${exampleReply()}\n\`\`\``, SYLLABUS)?.parts).toHaveLength(3);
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
      SYLLABUS,
    );
    expect(read).toEqual({
      number: null,
      title: "A ball thrown upwards",
      parts: [
        { label: "(a)", marks: null },
        { label: "(b)", marks: null },
      ],
      unsure: true,
      topics: {},
    });
  });

  it("reads a question with no parts, and a number given as a number", () => {
    expect(parseParts('{"number":7,"title":"Work to compress a spring","parts":[]}', SYLLABUS)).toEqual({
      number: "7",
      title: "Work to compress a spring",
      parts: [],
      unsure: false,
      topics: {},
    });
  });

  it("keeps a topic the syllabus has, for a part or for a question without parts", () => {
    const parts = parseParts(
      JSON.stringify({
        parts: [
          { label: "(a)", marks: 2, topic: "Kinematics" },
          { label: "(b)", marks: 2, topic: "no-such-topic" },
          { label: "(c)", marks: 2, topic: null },
          { label: "(d)", marks: 2, topic: "circular-motion" },
        ],
        topic: "fission",
      }),
      SYLLABUS,
    );
    expect(parts?.topics).toEqual({ "(a)": "kinematics", "(d)": "circular-motion" });
    const whole = parseParts('{"parts":[],"topic":"simple-harmonic-motion"}', SYLLABUS);
    expect(whole?.topics).toEqual({ "": "simple-harmonic-motion" });
  });

  it("says which topic the part the student is on has", () => {
    const mixed = { "(a)": "newtons-laws", "(b)": "work-energy-and-power" };
    expect(topicOfPart(mixed, "(b)")).toBe("work-energy-and-power");
    // Without a part to go by, parts on different topics give no answer.
    expect(topicOfPart(mixed, null)).toBeNull();
    expect(topicOfPart(mixed, "(c)")).toBeNull();
    expect(topicOfPart({ "(a)": "kinematics", "(b)": "kinematics" }, "(c)")).toBe("kinematics");
    expect(topicOfPart({ "": "fission" }, null)).toBe("fission");
    expect(topicOfPart({}, null)).toBeNull();
  });

  it("returns null for anything that is not the JSON object asked for", () => {
    expect(parseParts("It has three parts.", SYLLABUS)).toBeNull();
    expect(parseParts('{"title":"A block"}', SYLLABUS)).toBeNull();
    expect(parseParts('{"parts":[', SYLLABUS)).toBeNull();
  });
});
