import { describe, expect, it } from "vitest";
import { linesFor } from "../src/pages/Stuck";

const point = (label: string, ...points: string[]) => ({ label, marks: points.length, points });

describe("the lines of a mark scheme shown for a part", () => {
  const scheme = [point("(a)", "uses mgh", "height in metres"), point("(b)", "no friction")];

  it("are that part's marking points, in the mark scheme's order", () => {
    expect(linesFor(scheme, "(a)")).toEqual([
      { part: "(a)", text: "uses mgh" },
      { part: "(a)", text: "height in metres" },
    ]);
    expect(linesFor(scheme, "(b)")).toEqual([{ part: "(b)", text: "no friction" }]);
  });

  it("take in the smaller parts a mark scheme splits the part into", () => {
    const split = [point("(a)(i)", "first"), point("(a)(ii)", "second"), point("(b)", "third")];
    expect(linesFor(split, "(a)").map((line) => line.part)).toEqual(["(a)(i)", "(a)(ii)"]);
  });

  it("are the whole question's when the question has no parts, or the part is not in the mark scheme", () => {
    expect(linesFor([point("", "one", "two")], undefined)).toEqual([
      { part: "", text: "one" },
      { part: "", text: "two" },
    ]);
    expect(linesFor(scheme, "(c)")).toHaveLength(3);
  });
});
