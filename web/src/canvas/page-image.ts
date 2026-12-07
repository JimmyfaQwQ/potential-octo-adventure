/**
 * Turns a page into the image the companion reads: the ink on white, with a
 * number printed just to the left of every line.
 *
 * The core decides what the lines are (core/src/lines.rs). This file only
 * draws. It runs in the browser; the Worker never renders a page.
 */
import type { InkPage } from "../../../core/pkg/ink_core.js";
import { drawStroke, INK_COLOR, NUMBER_COLOR } from "./draw";

/** A line of typed text, which lives outside the core. Coordinates are page units. */
export interface TypedLine {
  x: number;
  y: number;
  width: number;
  height: number;
  text: string;
  /** A CSS font, for example "20px Inter Variable". */
  font: string;
}

export interface PageLine {
  /** The number printed beside the line; the companion's notes refer to it. */
  number: number;
  /** [minX, minY, maxX, maxY] in page units. */
  rect: [number, number, number, number];
  /**
   * The strokes that make up the line. A note remembers these, not the
   * number: numbers are handed out afresh every time a page is rendered.
   */
  strokeIds: number[];
}

export interface PageImage {
  blob: Blob;
  width: number;
  height: number;
  lines: PageLine[];
}

export interface PageImageOptions {
  typed?: TypedLine[];
  /** The longest side of the image in pixels. Models scale larger images down anyway. */
  maxSide?: number;
}

/** Room on the left of the ink for the numbers, and around the rest, in page units. */
const GUTTER = 52;
const PADDING = 24;
/** A number's distance from the start of its line, and its size, in page units. */
const NUMBER_GAP = 16;
const NUMBER_SIZE = 17;
/** Numbers are never drawn smaller than this many pixels, however far the page is scaled down. */
const MIN_NUMBER_PIXELS = 13;
/** Small pages are enlarged a little, so thin strokes do not blur. */
const MAX_SCALE = 1.5;

/** The lines of a page: their numbers, where they are, and which strokes are in them. */
export function linesOf(page: InkPage, typed: TypedLine[] = []): PageLine[] {
  const typedRects = new Float32Array(
    typed.flatMap((line) => [line.x, line.y, line.x + line.width, line.y + line.height]),
  );
  const rects = page.lineRects(typedRects);
  const numbers = page.lineNumbers(typedRects);
  const ids = page.strokeIds();

  const lines: PageLine[] = [];
  for (let i = 0; i < rects.length / 4; i++) {
    lines.push({
      number: i + 1,
      rect: [rects[i * 4], rects[i * 4 + 1], rects[i * 4 + 2], rects[i * 4 + 3]] as PageLine["rect"],
      strokeIds: [],
    });
  }
  ids.forEach((id, index) => {
    lines[(numbers[index] as number) - 1]?.strokeIds.push(id);
  });
  return lines;
}

/** Renders the page, or returns null when there is nothing on it. */
export async function renderPageImage(
  page: InkPage,
  options: PageImageOptions = {},
): Promise<PageImage | null> {
  const { typed = [], maxSide = 1600 } = options;
  const lines = linesOf(page, typed);
  if (lines.length === 0) return null;

  const minX = Math.min(...lines.map((line) => line.rect[0])) - GUTTER;
  const minY = Math.min(...lines.map((line) => line.rect[1])) - PADDING;
  const maxX = Math.max(...lines.map((line) => line.rect[2])) + PADDING;
  const maxY = Math.max(...lines.map((line) => line.rect[3])) + PADDING;
  const scale = Math.min(MAX_SCALE, maxSide / Math.max(maxX - minX, maxY - minY));

  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil((maxX - minX) * scale);
  canvas.height = Math.ceil((maxY - minY) * scale);
  const context = canvas.getContext("2d");
  if (!context) throw new Error("This browser cannot draw to a canvas.");

  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  // From here on, coordinates are page units.
  context.setTransform(scale, 0, 0, scale, -minX * scale, -minY * scale);

  context.strokeStyle = INK_COLOR;
  context.fillStyle = INK_COLOR;
  for (const id of page.strokeIds()) drawStroke(context, page.strokeSamples(id));

  context.textBaseline = "top";
  for (const line of typed) {
    context.font = line.font;
    context.fillText(line.text, line.x, line.y);
  }

  const numberSize = Math.max(NUMBER_SIZE, MIN_NUMBER_PIXELS / scale);
  context.font = `500 ${numberSize}px "Inter Variable", system-ui, sans-serif`;
  context.fillStyle = NUMBER_COLOR;
  context.textAlign = "right";
  context.textBaseline = "middle";
  for (const line of lines) {
    context.fillText(String(line.number), line.rect[0] - NUMBER_GAP, (line.rect[1] + line.rect[3]) / 2);
  }

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (result) => (result ? resolve(result) : reject(new Error("The page could not be encoded."))),
      "image/png",
    );
  });
  return { blob, width: canvas.width, height: canvas.height, lines };
}
