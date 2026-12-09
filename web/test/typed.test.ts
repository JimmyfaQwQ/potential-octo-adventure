import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { InkPage, initSync } from "../../core/pkg/ink_core.js";
import { decodeSavedPage, encodeSavedPage, NewerLayout } from "../src/canvas/saved-page";
import {
  deleteSelection,
  insideLoop,
  type TypedLine,
  TypedPage,
  type TypedText,
  typedAt,
  typedInLoop,
  typedNear,
  undo,
  wrapPoint,
} from "../src/canvas/typed";

// Typed lines live outside the ink core, but share its Undo history. These
// tests run the real core, loaded from disk as in ink.test.ts, so that the
// order of ink and typing in one history is checked for real.
beforeAll(() => {
  const bytes = readFileSync(new URL("../../core/pkg/ink_core_bg.wasm", import.meta.url));
  initSync({ module: bytes });
});

function draw(page: InkPage, from: [number, number], to: [number, number]): number {
  page.beginStroke(from[0], from[1], 0.5);
  page.extendStroke(new Float32Array([to[0], to[1], 0.5]));
  return page.endStroke();
}

/** Types a new line, the way the page does it. */
function type(page: InkPage, typed: TypedPage, x: number, y: number, text: string): number {
  const before = typed.lines;
  const id = typed.newId();
  typed.lines = [...before, { id, x, y, text }];
  typed.record(page, before);
  return id;
}

function boxed(line: TypedText): TypedLine {
  return { ...line, width: 100, height: 24, font: "20px sans-serif" };
}

describe("typed lines and the one Undo", () => {
  it("takes back ink and typing in the order they happened", () => {
    const page = new InkPage();
    const typed = new TypedPage();
    draw(page, [0, 0], [10, 0]);
    type(page, typed, 0, 40, "v = u + at");
    draw(page, [0, 80], [10, 80]);

    expect(undo(page, typed)).toBe(true); // the second stroke
    expect(page.strokeIds().length).toBe(1);
    expect(typed.lines.length).toBe(1);

    expect(undo(page, typed)).toBe(true); // the typed line
    expect(typed.lines.length).toBe(0);
    expect(page.strokeIds().length).toBe(1);

    expect(undo(page, typed)).toBe(true); // the first stroke
    expect(page.isEmpty()).toBe(true);
    expect(undo(page, typed)).toBe(false);
  });

  it("brings back a changed line as it was", () => {
    const page = new InkPage();
    const typed = new TypedPage();
    const id = type(page, typed, 0, 0, "F = ma");
    const before = typed.lines;
    typed.lines = before.map((line) => (line.id === id ? { ...line, text: "F = 2ma" } : line));
    typed.record(page, before);

    undo(page, typed);
    expect(typed.lines).toEqual([{ id, x: 0, y: 0, text: "F = ma" }]);
  });

  it("takes back ink and typing that changed together in one step", () => {
    const page = new InkPage();
    const typed = new TypedPage();
    const stroke = draw(page, [0, 0], [10, 0]);
    const line = type(page, typed, 20, 0, "so a = 3");

    // Both are dragged 5 down: the ink moves in the core, the line here.
    page.moveStrokes(new Uint32Array([stroke]), 0, 5);
    const before = typed.lines;
    typed.lines = before.map((each) => ({ ...each, y: each.y + 5 }));
    typed.record(page, before, true);
    expect(page.strokeSamples(stroke)[1]).toBe(5);

    expect(undo(page, typed)).toBe(true);
    expect(page.strokeSamples(stroke)[1]).toBe(0);
    expect(typed.lines[0]?.y).toBe(0);

    // The next step back is the typing of the line, not half of the move.
    expect(undo(page, typed)).toBe(true);
    expect(typed.lines).toEqual([]);
    expect(page.strokeIds()).toEqual(new Uint32Array([stroke]));
    expect(line).toBe(1);
  });

  it("deletes a selection of both kinds as one step", () => {
    const page = new InkPage();
    const typed = new TypedPage();
    const stroke = draw(page, [0, 0], [10, 0]);
    const kept = type(page, typed, 0, 40, "kept");
    const gone = type(page, typed, 0, 80, "gone");

    expect(deleteSelection(page, typed, { strokes: [stroke], typed: [gone] })).toBe(true);
    expect(page.isEmpty()).toBe(true);
    expect(typed.lines.map((line) => line.id)).toEqual([kept]);

    undo(page, typed);
    expect(page.strokeIds().length).toBe(1);
    expect(typed.lines.map((line) => line.id)).toEqual([kept, gone]);

    expect(deleteSelection(page, typed, { strokes: [], typed: [] })).toBe(false);
  });

  it("gives a reopened page ids that do not repeat", () => {
    const typed = new TypedPage([
      { id: 3, x: 0, y: 0, text: "a" },
      { id: 7, x: 0, y: 40, text: "b" },
    ]);
    expect(typed.newId()).toBe(8);
    expect(new TypedPage().newId()).toBe(1);
  });
});

describe("wrapping a typed line", () => {
  // "Fits" here means at most 20 letters; on the page it means ending inside the paper on screen.
  const fits = (text: string) => text.length <= 20;

  it("leaves a line that fits alone", () => {
    expect(wrapPoint("the work done", fits)).toBeNull();
  });

  it("breaks at the last space that still leaves the first part fitting", () => {
    const text = "the work done on the car";
    const at = wrapPoint(text, fits);
    expect(text.slice(0, at ?? 0)).toBe("the work done on the");
    expect(text.slice((at ?? 0) + 1)).toBe("car");
  });

  it("leaves one long word, and a line with nowhere to break, to run on", () => {
    expect(wrapPoint("x".repeat(40), fits)).toBeNull();
    expect(wrapPoint(` ${"x".repeat(40)}`, fits)).toBeNull();
    // A line that starts beyond the edge: nothing fits, so nothing is broken.
    expect(wrapPoint("the work done on the car", () => false)).toBeNull();
  });
});

describe("finding typed lines", () => {
  const lines = [boxed({ id: 1, x: 0, y: 0, text: "a" }), boxed({ id: 2, x: 50, y: 10, text: "b" })];

  it("finds the lines under a position, the newest on top", () => {
    expect(typedNear(lines, 60, 15, 0).map((line) => line.id)).toEqual([1, 2]);
    expect(typedAt(lines, 60, 15, 0)?.id).toBe(2);
    expect(typedAt(lines, 10, 5, 0)?.id).toBe(1);
    expect(typedAt(lines, 300, 300, 5)).toBeUndefined();
    // Just outside the box, within reach.
    expect(typedAt(lines, -4, 0, 5)?.id).toBe(1);
  });

  it("picks the lines whose middle a loop goes round", () => {
    const loop = [-10, -10, 120, -10, 120, 30, -10, 30];
    expect(typedInLoop(lines, loop)).toEqual([1, 2]);
    expect(typedInLoop(lines, [-10, -10, 60, -10, 60, 30, -10, 30])).toEqual([1]);
    // A tap leaves a loop of one point, which holds nothing.
    expect(insideLoop(5, 5, [5, 5])).toBe(false);
  });
});

describe("a saved page", () => {
  it("comes back with its ink and its typed lines", () => {
    const page = new InkPage();
    draw(page, [1, 2], [30, 4]);
    const typed: TypedText[] = [{ id: 1, x: 12.5, y: -40, text: "λ = 5.0 × 10⁻⁷ m" }];

    const saved = decodeSavedPage(encodeSavedPage(page.toBytes(), typed));
    expect(saved.typed).toEqual(typed);
    expect(InkPage.fromBytes(saved.ink).strokeIds().length).toBe(1);
  });

  it("still opens a page saved before typing existed", () => {
    const page = new InkPage();
    draw(page, [1, 2], [30, 4]);
    const saved = decodeSavedPage(page.toBytes());
    expect(saved.typed).toEqual([]);
    expect(InkPage.fromBytes(saved.ink).strokeIds().length).toBe(1);
  });

  it("keeps which part the student is on and where each part starts, and opens a page saved before parts", () => {
    const parts = { current: "(b)", marks: [{ label: "(b)", y: 260 }] };
    const saved = decodeSavedPage(encodeSavedPage(new InkPage().toBytes(), [], undefined, parts));
    expect(saved.parts).toEqual(parts);

    // Layout 2 is the same bytes without the parts.
    const older = encodeSavedPage(new InkPage().toBytes(), [{ id: 1, x: 0, y: 0, text: "F = ma" }]);
    older[1] = 2;
    expect(decodeSavedPage(older)).toMatchObject({
      typed: [{ text: "F = ma" }],
      parts: { current: null, marks: [] },
    });

    // Marks that are not marks are dropped.
    const odd = { current: 3, marks: [{ label: "(a)", y: 20 }, { label: "(b)" }, null] };
    expect(
      decodeSavedPage(encodeSavedPage(new InkPage().toBytes(), [], undefined, odd as never)).parts,
    ).toEqual({
      current: null,
      marks: [{ label: "(a)", y: 20 }],
    });
  });

  it("refuses bytes it cannot read, and drops lines that are not lines", () => {
    const good = encodeSavedPage(new InkPage().toBytes(), []);
    const newer = good.slice();
    newer[1] = 9;
    // A page from a newer build is whole, so it is told apart from a damaged one and is not saved over.
    expect(() => decodeSavedPage(newer)).toThrow(NewerLayout);
    expect(() => decodeSavedPage(good.subarray(0, 4))).toThrow();
    expect(() => decodeSavedPage(good.subarray(0, 4))).not.toThrow(NewerLayout);

    const odd = [{ id: 1, x: 0, y: 0, text: "fine" }, { id: 2, x: "left", y: 0, text: "no" }, null];
    const saved = decodeSavedPage(encodeSavedPage(new InkPage().toBytes(), odd as TypedText[]));
    expect(saved.typed).toEqual([{ id: 1, x: 0, y: 0, text: "fine" }]);
  });
});
