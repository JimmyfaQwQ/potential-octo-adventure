import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { formatVersion, InkPage, InkViewport, initSync } from "../../core/pkg/ink_core.js";

// The browser fetches the .wasm file; here the same build output is loaded
// from disk. evals/ relies on this to rasterise pages in Node, so these tests
// also guard the "one build, browser and Node" assumption.
//
// The logic itself is tested in Rust (`cargo test`). What is checked here is
// the boundary: that arrays, bytes and the "nothing" values arrive in
// JavaScript the way core/src/lib.rs says they do.
beforeAll(() => {
  const bytes = readFileSync(new URL("../../core/pkg/ink_core_bg.wasm", import.meta.url));
  initSync({ module: bytes });
});

/** Draws a straight stroke and returns its id. */
function draw(page: InkPage, from: [number, number], to: [number, number]): number {
  page.beginStroke(from[0], from[1], 0.5);
  page.extendStroke(new Float32Array([to[0], to[1], 0.5]));
  return page.endStroke();
}

describe("the ink core, loaded in Node", () => {
  it("instantiates from bytes and answers a call", () => {
    expect(formatVersion()).toBe(1);
  });

  it("takes pen samples in and gives a stroke's samples back as triples", () => {
    const page = new InkPage();
    expect(page.isEmpty()).toBe(true);
    expect(page.endStroke()).toBe(0); // the pen was not down
    expect(Array.from(page.bounds())).toEqual([]);

    page.beginStroke(1, 2, 0.5);
    page.extendStroke(new Float32Array([4, 2, 0.75, 4, 9, 1]));
    expect(Array.from(page.drawingSamples())).toEqual([1, 2, 0.5, 4, 2, 0.75, 4, 9, 1]);
    const id = page.endStroke();

    expect(id).toBeGreaterThan(0);
    expect(Array.from(page.strokeIds())).toEqual([id]);
    expect(Array.from(page.strokeSamples(id))).toEqual([1, 2, 0.5, 4, 2, 0.75, 4, 9, 1]);
    expect(Array.from(page.strokeSamples(999))).toEqual([]);
    expect(Array.from(page.bounds())).toEqual([1, 2, 4, 9]);
  });

  it("finds, erases, selects, moves and deletes strokes", () => {
    const page = new InkPage();
    const top = draw(page, [0, 0], [10, 0]);
    const middle = draw(page, [0, 10], [10, 10]);
    const bottom = draw(page, [0, 20], [10, 20]);

    expect(page.strokeAt(5, 0.5, 2)).toBe(top);
    expect(page.strokeAt(5, 5, 2)).toBe(0);

    page.beginErase();
    expect(page.eraseAt(5, 10, 2)).toBe(1);
    page.endErase();
    expect(Array.from(page.strokeIds())).toEqual([top, bottom]);

    const lasso = new Float32Array([-1, 15, 11, 15, 11, 25, -1, 25]);
    expect(Array.from(page.strokesInLasso(lasso))).toEqual([bottom]);

    expect(page.moveStrokes(new Uint32Array([bottom]), 0, 5)).toBe(true);
    expect(Array.from(page.strokeSamples(bottom))).toEqual([0, 25, 0.5, 10, 25, 0.5]);

    expect(page.deleteStrokes(new Uint32Array([top]))).toBe(1);
    expect(Array.from(page.strokeIds())).toEqual([bottom]);
    expect(middle).not.toBe(bottom);
  });

  it("undoes ink and outside changes in one order", () => {
    const page = new InkPage();
    expect(page.undo()).toBe(-1); // nothing to undo
    draw(page, [0, 0], [10, 0]);
    page.recordExternal(7);
    expect(page.canUndo()).toBe(true);
    expect(page.undo()).toBe(7); // the outside change's own number
    expect(page.undo()).toBe(0); // ink
    expect(page.isEmpty()).toBe(true);
  });

  it("saves a page to bytes and opens it again", () => {
    const page = new InkPage();
    const id = draw(page, [1.5, -2], [30, 40]);
    const bytes = page.toBytes();
    expect(bytes).toBeInstanceOf(Uint8Array);
    expect(bytes[0]).toBe(formatVersion());

    const reopened = InkPage.fromBytes(bytes);
    expect(Array.from(reopened.strokeSamples(id))).toEqual([1.5, -2, 0.5, 30, 40, 0.5]);
    expect(reopened.canUndo()).toBe(false);

    expect(() => InkPage.fromBytes(new Uint8Array([9, 1, 2]))).toThrow("format 9");
    expect(() => InkPage.fromBytes(new Uint8Array())).toThrow("empty");
  });

  it("converts between screen and page positions", () => {
    const view = new InkViewport();
    view.pan(-100, 50);
    expect(Array.from(view.toPage(0, 0))).toEqual([100, -50]);
    view.zoomAt(0, 0, 2);
    expect(view.scale).toBe(2);
    expect(Array.from(view.toScreen(100, -50))).toEqual([0, 0]);
    expect(view.offsetX).toBe(-200);
  });
});
