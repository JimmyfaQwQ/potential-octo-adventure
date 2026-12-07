/**
 * Typed text on the scratch paper.
 *
 * "同一张纸接受打字和笔迹" (docs/spec.md). A line of typed text is treated
 * like a line of handwriting: Select moves and deletes it, the eraser takes
 * the whole line, Undo reaches it in order, and it is grouped into lines and
 * drawn into the image the companion reads.
 *
 * The text itself stays here, outside the ink core (docs/engineering.md).
 * The core only keeps each typing change's place in its Undo history and
 * hands back a number when that change is the next one to undo.
 */
import type { InkPage } from "../../../core/pkg/ink_core.js";

/** One line of typed text, as it is saved. `x` and `y` are the top left corner of its box, in page units. */
export interface TypedText {
  id: number;
  x: number;
  y: number;
  text: string;
}

/** A line of typed text with its box measured, ready to draw, hit and group into lines. */
export interface TypedLine extends TypedText {
  width: number;
  height: number;
  /** A CSS font, for example '20px "Inter Variable"'. */
  font: string;
}

/** What is selected on a page: strokes by the core's ids, typed lines by theirs. */
export interface Selection {
  strokes: number[];
  typed: number[];
}

export const NOTHING_SELECTED: Selection = { strokes: [], typed: [] };

export function isEmptySelection(selection: Selection): boolean {
  return selection.strokes.length === 0 && selection.typed.length === 0;
}

/** Typed text is the student's own writing, so it is set in the ink's colour, in Inter (docs/design.md). */
export const TYPED_SIZE = 20;
export const TYPED_FONT = `${TYPED_SIZE}px "Inter Variable", system-ui, sans-serif`;
/** The height of a typed line's box, in page units. */
export const TYPED_HEIGHT = 24;
/**
 * How far Return moves down. More than the box's height, so that the core's
 * line grouping (core/src/lines.rs) keeps two typed lines apart: it joins
 * things whose middles are within 0.6 of the writing's height.
 */
export const TYPED_STEP = 32;

/**
 * The typed lines of one page, and what Undo needs to take a typing change
 * back.
 *
 * `lines` is never changed in place. Every edit puts a new array there, so
 * the array from before an edit is a snapshot of the page at that moment.
 */
export class TypedPage {
  lines: readonly TypedText[];
  private nextId: number;
  private nextToken = 1;
  /**
   * What each number given to the core's history stands for. Steps the core
   * has dropped off the far end of its history stay here; each holds only an
   * array of lines it shares with its neighbours.
   */
  private steps = new Map<number, { before: readonly TypedText[]; withInk: boolean }>();

  constructor(lines: readonly TypedText[] = []) {
    this.lines = lines;
    this.nextId = lines.reduce((highest, line) => Math.max(highest, line.id), 0) + 1;
  }

  /** An id for a new line. */
  newId(): number {
    return this.nextId++;
  }

  /**
   * Notes that the lines changed from `before` to what they are now, as one
   * step for Undo.
   *
   * `withInk` says the ink change the core recorded just before this is part
   * of the same step: a line of ink and a typed line moved together, or one
   * drag of the eraser across both. Undo then takes both back at once.
   */
  record(page: InkPage, before: readonly TypedText[], withInk = false) {
    const token = this.nextToken++;
    this.steps.set(token, { before, withInk });
    page.recordExternal(token);
  }

  /** Takes back the step the core's Undo just handed over. */
  reverse(page: InkPage, token: number) {
    const step = this.steps.get(token);
    if (!step) return;
    this.steps.delete(token);
    this.lines = step.before;
    if (step.withInk) page.undo();
  }
}

/** Undo for the ink and the typing of a page together. Returns false when there was nothing to undo. */
export function undo(page: InkPage, typed: TypedPage): boolean {
  const result = page.undo();
  if (result < 0) return false;
  if (result > 0) typed.reverse(page, result);
  return true;
}

/** Deletes what is selected, as one step for Undo. Returns whether anything went. */
export function deleteSelection(page: InkPage, typed: TypedPage, selection: Selection): boolean {
  const inkGone = page.deleteStrokes(new Uint32Array(selection.strokes)) > 0;
  const before = typed.lines;
  const kept = before.filter((line) => !selection.typed.includes(line.id));
  if (kept.length === before.length) return inkGone;
  typed.lines = kept;
  typed.record(page, before, inkGone);
  return true;
}

// --- Measuring. Only this part needs a browser. ---

let measuring: CanvasRenderingContext2D | null = null;
const widths = new Map<string, number>();

/** The width of a run of typed text, in page units. */
export function typedWidth(text: string): number {
  let width = widths.get(text);
  if (width === undefined) {
    measuring ??= document.createElement("canvas").getContext("2d");
    if (!measuring) return text.length * TYPED_SIZE * 0.5;
    measuring.font = TYPED_FONT;
    width = measuring.measureText(text).width;
    widths.set(text, width);
  }
  return width;
}

/** The typed lines with their boxes. */
export function measured(lines: readonly TypedText[]): TypedLine[] {
  return lines.map((line) => ({
    ...line,
    width: typedWidth(line.text),
    height: TYPED_HEIGHT,
    font: TYPED_FONT,
  }));
}

/**
 * Resolves once the typing font is loaded. Widths measured before that were
 * taken with a fallback font, so they are forgotten.
 */
export async function typedFontReady(): Promise<void> {
  await document.fonts.load(TYPED_FONT);
  widths.clear();
}

// --- Wrapping. ---

/**
 * Where to break a line that has grown too long to fit: the place of the last
 * space with text before it that still fits. The words after that space go
 * to a new line below.
 *
 * Returns null when the line fits, and when there is nowhere to break it: one
 * long word with no space in it is left to run on.
 */
export function wrapPoint(text: string, fits: (head: string) => boolean): number | null {
  if (fits(text)) return null;
  for (let at = text.lastIndexOf(" "); at > 0; at = text.lastIndexOf(" ", at - 1)) {
    const head = text.slice(0, at);
    if (head.trim() !== "" && fits(head)) return at;
  }
  return null;
}

// --- Finding typed lines. ---

/** The typed lines whose box comes within `radius` of a position, oldest first. */
export function typedNear(lines: TypedLine[], x: number, y: number, radius: number): TypedLine[] {
  return lines.filter(
    (line) =>
      x >= line.x - radius &&
      x <= line.x + line.width + radius &&
      y >= line.y - radius &&
      y <= line.y + line.height + radius,
  );
}

/** The topmost typed line within `radius` of a position. */
export function typedAt(lines: TypedLine[], x: number, y: number, radius: number): TypedLine | undefined {
  return typedNear(lines, x, y, radius).at(-1);
}

/** Whether a position is inside a loop given as x, y pairs. A loop of fewer than three corners holds nothing. */
export function insideLoop(x: number, y: number, corners: ArrayLike<number>): boolean {
  const count = Math.floor(corners.length / 2);
  if (count < 3) return false;
  let inside = false;
  for (let i = 0, j = count - 1; i < count; j = i++) {
    const xi = corners[i * 2] as number;
    const yi = corners[i * 2 + 1] as number;
    const xj = corners[j * 2] as number;
    const yj = corners[j * 2 + 1] as number;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** The typed lines a loop picks: those whose middle is inside it. */
export function typedInLoop(lines: TypedLine[], corners: ArrayLike<number>): number[] {
  return lines
    .filter((line) => insideLoop(line.x + line.width / 2, line.y + line.height / 2, corners))
    .map((line) => line.id);
}
