/**
 * Pulls a photographed page flat (docs/decisions.md, "推进").
 *
 * A photo is never square to the sheet: the sheet shows as a lopsided
 * four-sided shape, its lines of print slant, and the desk shows at the
 * edges. Given the sheet's four corners (worker/src/app/turn.ts), this maps
 * that shape onto an upright rectangle, which straightens the lines and
 * leaves the desk out.
 *
 * A canvas can turn, shift and scale a picture by itself but cannot undo
 * perspective, so each pixel of the flat page is looked up in the photo.
 */

/**
 * The sheet's corners in the photo, each [x, y] in percent of its width and
 * height, in the order top-left, top-right, bottom-right, bottom-left as
 * they lie in the photo.
 */
export type Corners = [[number, number], [number, number], [number, number], [number, number]];

type Point = [number, number];

/** The longest side of a flattened page, the same as any page (./pages.ts). */
const MAX_SIDE = 1600;

/** Corners this close to the image's own, in percent, mean the sheet is the image: a scan, not a photo. */
const NEAR = 1.5;

/** True when the corners are the image's own corners, so there is nothing to pull flat. */
export function fillsImage(corners: Corners): boolean {
  const own: Point[] = [
    [0, 0],
    [100, 0],
    [100, 100],
    [0, 100],
  ];
  return corners.every(
    ([x, y], index) =>
      Math.abs(x - (own[index] as Point)[0]) <= NEAR && Math.abs(y - (own[index] as Point)[1]) <= NEAR,
  );
}

/**
 * The eight numbers of the mapping that carries each of four points in
 * `from` to its partner in `to`. With them, (x, y) goes to
 * ((a·x + b·y + c) / (g·x + h·y + 1), (d·x + e·y + f) / (g·x + h·y + 1)).
 */
export function mapping(from: readonly Point[], to: readonly Point[]): number[] {
  // Two equations a point; eight unknowns. Solved by elimination with pivoting.
  const rows: number[][] = [];
  for (let index = 0; index < 4; index++) {
    const [x, y] = from[index] as Point;
    const [u, v] = to[index] as Point;
    rows.push([x, y, 1, 0, 0, 0, -u * x, -u * y, u]);
    rows.push([0, 0, 0, x, y, 1, -v * x, -v * y, v]);
  }
  for (let column = 0; column < 8; column++) {
    let pivot = column;
    for (let row = column + 1; row < 8; row++) {
      if (
        Math.abs((rows[row] as number[])[column] as number) >
        Math.abs((rows[pivot] as number[])[column] as number)
      ) {
        pivot = row;
      }
    }
    [rows[column], rows[pivot]] = [rows[pivot] as number[], rows[column] as number[]];
    const lead = (rows[column] as number[])[column] as number;
    if (Math.abs(lead) < 1e-12)
      throw new Error("The four corners do not make a shape that can be pulled flat.");
    for (let row = 0; row < 8; row++) {
      if (row === column) continue;
      const factor = ((rows[row] as number[])[column] as number) / lead;
      if (factor === 0) continue;
      for (let k = column; k < 9; k++) {
        (rows[row] as number[])[k] =
          ((rows[row] as number[])[k] as number) - factor * ((rows[column] as number[])[k] as number);
      }
    }
  }
  return rows.map((row, index) => (row[8] as number) / (row[index] as number));
}

/** Where the mapping carries a point. */
export function carry(numbers: readonly number[], x: number, y: number): Point {
  const [a, b, c, d, e, f, g, h] = numbers as [
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
  ];
  const below = g * x + h * y + 1;
  return [(a * x + b * y + c) / below, (d * x + e * y + f) / below];
}

/** The size of the flat page, from the lengths of the sheet's sides in the photo. */
export function flatSize(points: readonly Point[]): [number, number] {
  const side = (a: number, b: number) =>
    Math.hypot(
      (points[a] as Point)[0] - (points[b] as Point)[0],
      (points[a] as Point)[1] - (points[b] as Point)[1],
    );
  const width = (side(0, 1) + side(3, 2)) / 2;
  const height = (side(0, 3) + side(1, 2)) / 2;
  const scale = Math.min(1, MAX_SIDE / Math.max(width, height));
  return [Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale))];
}

/** The photographed sheet as an upright rectangle. Where a corner lay outside the photo, the page is white. */
export function flattened(photo: HTMLCanvasElement, corners: Corners): HTMLCanvasElement {
  const points = corners.map(([x, y]): Point => [(x / 100) * photo.width, (y / 100) * photo.height]);
  const [width, height] = flatSize(points);
  // From a pixel of the flat page back to the place in the photo that shows it.
  const back = mapping(
    [
      [0, 0],
      [width, 0],
      [width, height],
      [0, height],
    ],
    points,
  );

  const from = photo.getContext("2d")?.getImageData(0, 0, photo.width, photo.height);
  const page = document.createElement("canvas");
  page.width = width;
  page.height = height;
  const context = page.getContext("2d");
  if (!from || !context) throw new Error("This browser cannot draw to a canvas.");
  const into = context.createImageData(width, height);
  const source = from.data;
  const target = into.data;
  const [a, b, c, d, e, f, g, h] = back as [number, number, number, number, number, number, number, number];
  const lastX = photo.width - 1;
  const lastY = photo.height - 1;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const below = g * x + h * y + 1;
      const u = (a * x + b * y + c) / below;
      const v = (d * x + e * y + f) / below;
      const at = (y * width + x) * 4;
      if (u < 0 || v < 0 || u > lastX || v > lastY) {
        target[at] = 255;
        target[at + 1] = 255;
        target[at + 2] = 255;
        target[at + 3] = 255;
        continue;
      }
      // Each pixel is a blend of the four photo pixels around the place it comes from.
      const x0 = Math.floor(u);
      const y0 = Math.floor(v);
      const x1 = Math.min(x0 + 1, lastX);
      const y1 = Math.min(y0 + 1, lastY);
      const fx = u - x0;
      const fy = v - y0;
      const p00 = (y0 * photo.width + x0) * 4;
      const p10 = (y0 * photo.width + x1) * 4;
      const p01 = (y1 * photo.width + x0) * 4;
      const p11 = (y1 * photo.width + x1) * 4;
      for (let channel = 0; channel < 3; channel++) {
        const top = (source[p00 + channel] as number) * (1 - fx) + (source[p10 + channel] as number) * fx;
        const bottom = (source[p01 + channel] as number) * (1 - fx) + (source[p11 + channel] as number) * fx;
        target[at + channel] = top * (1 - fy) + bottom * fy;
      }
      target[at + 3] = 255;
    }
  }
  context.putImageData(into, 0, 0);
  return page;
}
