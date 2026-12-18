import { describe, expect, it } from "vitest";
import { cutForNotes, type PictureNote } from "../src/pages/try-picture";

const note = (top: number, bottom: number, text: string): PictureNote => ({
  text,
  arrow: true,
  box: [0, top, 100, bottom],
});

describe("cutting a picture of working so that notes go under their lines", () => {
  it("is one piece when there are no notes", () => {
    const rows: [number, number][] = [
      [20, 40],
      [60, 80],
    ];
    expect(cutForNotes({ height: 100, notes: [], rows })).toEqual([{ from: 0, to: 100, notes: [] }]);
  });

  it("is cut under each line that has a note, halfway to the next line", () => {
    const rows: [number, number][] = [
      [20, 40],
      [60, 80],
      [100, 120],
    ];
    const first = note(20, 40, "what unit is this?");
    const last = note(100, 120, "balance first");
    expect(cutForNotes({ height: 140, notes: [last, first], rows })).toEqual([
      { from: 0, to: 50, notes: [first] },
      { from: 50, to: 140, notes: [last] },
    ]);
  });

  it("never cuts between lines that stand side by side or run into each other", () => {
    // Two columns: the second column's line starts before the first column's line ends.
    const rows: [number, number][] = [
      [20, 60],
      [40, 80],
      [120, 140],
    ];
    const left = note(20, 60, "left column");
    expect(cutForNotes({ height: 160, notes: [left], rows })).toEqual([
      { from: 0, to: 100, notes: [left] },
      { from: 100, to: 160, notes: [] },
    ]);
  });
});
