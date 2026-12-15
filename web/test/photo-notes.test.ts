import { describe, expect, it } from "vitest";
import { photoNotesOf, sheetLayout, stackNotes } from "../src/pages/photo-notes";

describe("the companion's notes on photographed working", () => {
  const several = [
    "good: Your wavelength formula is right.",
    "note 1 12 30: this relation fits",
    "try (c): check the 6010 in your wavelength calculation.",
    "note 1 23 51: which medium is this speed for?",
    "try (d)(i): draw the arrow along the pipe.",
    "note 2 41 61: show the direction along the pipe",
    "desk: the wave speed in part (c)",
  ].join("\n");

  it("gives each note its page and place, and the number of the thing it points at", () => {
    expect(photoNotesOf(several, true)).toEqual([
      { page: 1, y: 12, x: 30, text: "this relation fits" },
      { page: 1, y: 23, x: 51, text: "which medium is this speed for?", number: 1 },
      { page: 2, y: 41, x: 61, text: "show the direction along the pipe", number: 2 },
    ]);
  });

  it("leaves the number off when there is one thing to look at", () => {
    const one =
      "good: Fine so far.\ntry: check the unit on that 85.\nnote 1 18 62: what unit is this?\ndesk: the unit";
    expect(photoNotesOf(one, true)).toEqual([{ page: 1, y: 18, x: 62, text: "what unit is this?" }]);
  });

  it("holds a note back until its line has ended, while the answer is arriving", () => {
    const arriving = "good: Fine so far.\ntry: check the unit on that 85.\nnote 1 18 62: what un";
    expect(photoNotesOf(arriving, false)).toEqual([]);
    expect(photoNotesOf(`${arriving}it is this?\n`, false)).toHaveLength(1);
  });

  it("leaves out a note that names a printed line, and keeps a mark inside the photo", () => {
    expect(photoNotesOf("complete: Nothing I'd change.\nnote 3: clear all the way down", true)).toEqual([]);
    expect(photoNotesOf("complete: Nothing I'd change.\nnote 1 104 50: clear", true)).toEqual([
      { page: 1, y: 100, x: 50, text: "clear" },
    ]);
  });
});

describe("stacking the notes beside a photo", () => {
  it("leaves notes that have room where they belong", () => {
    expect(stackNotes([10, 200, 400], [52, 26, 78])).toEqual([10, 200, 400]);
  });

  it("starts a note under the one above it when that one reaches down so far", () => {
    // The first is 78 tall and ends at 88; the second wanted to start at 40.
    expect(stackNotes([10, 40, 300], [78, 26, 26])).toEqual([10, 94, 300]);
    // A third is pushed by the second in turn.
    expect(stackNotes([10, 40, 100], [78, 26, 26])).toEqual([10, 94, 126]);
  });

  it("goes by where the notes belong, not by the order they came in", () => {
    expect(stackNotes([300, 10, 20], [26, 26, 26])).toEqual([300, 10, 42]);
  });

  it("starts no note above the photo", () => {
    expect(stackNotes([-13], [26])).toEqual([0]);
  });
});

describe("sizing a photo for the room there is", () => {
  const upright = { width: 1178, height: 1600 };

  it("shows a whole upright page beside its notes on a laptop", () => {
    // The right side of the question page at 1280 by 800, less its padding and the buttons.
    const layout = sheetLayout({ width: 624, height: 639 }, upright);
    expect(layout.margin).toBe(156);
    expect(layout.photo).toBe(454);
    expect((layout.photo * upright.height) / upright.width).toBeLessThan(639);
  });

  it("gives a photo that lies on its side the width that is left beside the notes", () => {
    const layout = sheetLayout({ width: 624, height: 639 }, { width: 1600, height: 1178 });
    expect(layout).toEqual({ photo: 454, margin: 156 });
  });

  it("lets a tall page scroll before it gets too small to read", () => {
    const layout = sheetLayout({ width: 900, height: 300 }, upright);
    expect(layout.photo).toBe(380);
  });

  it("puts the notes under the photo on a narrow screen", () => {
    expect(sheetLayout({ width: 342, height: 600 }, upright)).toEqual({ photo: 342, margin: 0 });
  });
});
