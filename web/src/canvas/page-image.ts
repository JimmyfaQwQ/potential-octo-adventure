/**
 * Turns a page into the image the companion reads: the ink on white, with a
 * number printed just to the left of every line.
 *
 * The core decides what the lines are (core/src/lines.rs). This file only
 * draws. It runs in the browser; the Worker never renders a page.
 *
 * The same drawing, without the numbers and with the parts' labels, is the
 * page as the student reads it beside their mark scheme (board:
 * MarkSchemeView), where the page is no longer written on.
 */
import type { InkPage } from "../../../core/pkg/ink_core.js";
import { drawStroke, drawTyped, INK_COLOR, NUMBER_COLOR } from "./draw";
import type { TypedLine } from "./typed";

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
  /** The typed lines in the line, by their ids. */
  typedIds: number[];
}

export interface PageImage {
  blob: Blob;
  width: number;
  height: number;
  /** Pixels of the image for one page unit. */
  scale: number;
  /** Where the image's top left corner is on the page, in page units: what places a line on the image. */
  origin: [number, number];
  lines: PageLine[];
}

export interface PageImageOptions {
  typed?: TypedLine[];
  /** The longest side of the image in pixels. Models scale larger images down anyway. */
  maxSide?: number;
  /** Left out for a page the student reads: the numbers are for the companion. */
  numbers?: boolean;
  /** The labels of the question's parts, where each part starts on the page (page units), drawn as on the paper. */
  labels?: readonly { label: string; y: number }[];
}

/** Room on the left of the ink for the numbers, and around the rest, in page units. */
const GUTTER = 52;
const PADDING = 24;
/** A number's distance from the start of its line, and its size, in page units. */
const NUMBER_GAP = 16;
const NUMBER_SIZE = 17;
/** Numbers are never drawn smaller than this many pixels, however far the page is scaled down. */
const MIN_NUMBER_PIXELS = 13;
/** The size of a part's label, in page units, as on the paper. */
const LABEL_SIZE = 12;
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
      typedIds: [],
    });
  }
  // The core answers for the strokes first, then for the typed lines.
  ids.forEach((id, index) => {
    lines[(numbers[index] as number) - 1]?.strokeIds.push(id);
  });
  typed.forEach((line, index) => {
    lines[(numbers[ids.length + index] as number) - 1]?.typedIds.push(line.id);
  });
  return lines;
}

/** Renders the page, or returns null when there is nothing on it. */
export async function renderPageImage(
  page: InkPage,
  options: PageImageOptions = {},
): Promise<PageImage | null> {
  const { typed = [], maxSide = 1600, numbers = true, labels = [] } = options;
  const lines = linesOf(page, typed);
  if (lines.length === 0) return null;

  const left = Math.min(...lines.map((line) => line.rect[0]));
  const minX = left - (numbers ? GUTTER : PADDING);
  const minY =
    Math.min(...lines.map((line) => line.rect[1]), ...labels.map((each) => each.y - LABEL_SIZE)) - PADDING;
  const maxX = Math.max(...lines.map((line) => line.rect[2])) + PADDING;
  const maxY =
    Math.max(...lines.map((line) => line.rect[3]), ...labels.map((each) => each.y + LABEL_SIZE)) + PADDING;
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

  for (const line of typed) drawTyped(context, line);

  context.fillStyle = NUMBER_COLOR;
  context.textBaseline = "middle";
  if (numbers) {
    const numberSize = Math.max(NUMBER_SIZE, MIN_NUMBER_PIXELS / scale);
    context.font = `500 ${numberSize}px "Inter Variable", system-ui, sans-serif`;
    context.textAlign = "right";
    for (const line of lines) {
      context.fillText(String(line.number), line.rect[0] - NUMBER_GAP, (line.rect[1] + line.rect[3]) / 2);
    }
  }
  // As on the paper (./InkSurface.tsx), in line with the left edge of what is written.
  context.font = `600 ${LABEL_SIZE}px "Inter Variable", system-ui, sans-serif`;
  context.textAlign = "left";
  for (const each of labels) context.fillText(each.label, left, each.y);

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (result) => (result ? resolve(result) : reject(new Error("The page could not be encoded."))),
      "image/png",
    );
  });
  return { blob, width: canvas.width, height: canvas.height, scale, origin: [minX, minY], lines };
}
