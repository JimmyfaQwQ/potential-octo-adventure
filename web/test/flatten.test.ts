import { describe, expect, it } from "vitest";
import { type Corners, carry, fillsImage, flatSize, mapping } from "../src/bring/flatten";

type Point = [number, number];

describe("pulling a photographed page flat", () => {
  it("carries each corner of the sheet to a corner of the rectangle", () => {
    const sheet: Point[] = [
      [102, 39],
      [1553, 78],
      [1586, 1178],
      [-40, 1064],
    ];
    const flat: Point[] = [
      [0, 0],
      [1500, 0],
      [1500, 1100],
      [0, 1100],
    ];
    const numbers = mapping(sheet, flat);
    sheet.forEach(([x, y], index) => {
      const [u, v] = carry(numbers, x, y);
      expect(u).toBeCloseTo((flat[index] as Point)[0], 6);
      expect(v).toBeCloseTo((flat[index] as Point)[1], 6);
    });
  });

  it("carries a point on an edge of the sheet to the same edge of the rectangle", () => {
    const sheet: Point[] = [
      [100, 50],
      [900, 120],
      [860, 1300],
      [60, 1180],
    ];
    const numbers = mapping(sheet, [
      [0, 0],
      [800, 0],
      [800, 1200],
      [0, 1200],
    ]);
    // Halfway along the top edge of the sheet lies on the top edge of the flat page.
    const [, v] = carry(numbers, 500, 85);
    expect(v).toBeCloseTo(0, 6);
    // And halfway down its left edge lies on the left edge.
    const [u] = carry(numbers, 80, 615);
    expect(u).toBeCloseTo(0, 6);
  });

  it("leaves a square sheet as it is", () => {
    const square: Point[] = [
      [0, 0],
      [10, 0],
      [10, 10],
      [0, 10],
    ];
    const numbers = mapping(square, square);
    expect(carry(numbers, 3, 7)[0]).toBeCloseTo(3, 9);
    expect(carry(numbers, 3, 7)[1]).toBeCloseTo(7, 9);
  });

  it("refuses four points that do not make a shape", () => {
    const line: Point[] = [
      [0, 0],
      [10, 0],
      [20, 0],
      [30, 0],
    ];
    expect(() => mapping(line, line)).toThrow();
  });

  it("sizes the flat page from the sheet's sides, no longer than a page may be", () => {
    expect(
      flatSize([
        [0, 0],
        [800, 0],
        [820, 1000],
        [-20, 1000],
      ]),
    ).toEqual([820, 1000]);
    const [width, height] = flatSize([
      [0, 0],
      [2400, 0],
      [2400, 3200],
      [0, 3200],
    ]);
    expect([width, height]).toEqual([1200, 1600]);
  });
});

describe("telling a scan from a photo", () => {
  it("knows a sheet that is the whole image", () => {
    const scan: Corners = [
      [0, 0],
      [100, 0],
      [100, 100],
      [0.8, 99.4],
    ];
    expect(fillsImage(scan)).toBe(true);
  });

  it("knows a sheet with desk around it", () => {
    const photo: Corners = [
      [3.5, 2],
      [96, 4.5],
      [98.5, 97],
      [1, 95.5],
    ];
    expect(fillsImage(photo)).toBe(false);
  });
});
