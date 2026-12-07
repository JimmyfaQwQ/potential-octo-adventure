/**
 * What the companion leaves on a page: its notes, each beside one line of the
 * student's working (docs/spec.md, "手写画布": "反馈直接标在学生自己的笔迹旁边").
 *
 * The companion points at a line by the number printed beside it in the
 * image it was sent. Numbers are handed out afresh every time a page is
 * rendered, so a note does not keep the number. It keeps what the line was
 * made of at that moment: which strokes, and which typed lines with which
 * words. The note belongs to that line for as long as the line is still
 * made of exactly those. Rub out one of its strokes, write more into it or
 * change its typed words, and the note is gone ("那一行改写后标签消失").
 * Moving the line keeps the note, because the line is still the same line.
 */
import type { PageLine } from "./page-image";
import type { TypedText } from "./typed";

export interface Note {
  /** The companion's words. */
  text: string;
  /**
   * Whether the note is drawn with an arrow pointing back at the line. The
   * boards draw one on a note that asks something of the line, and none on
   * the note beside a page with nothing to change.
   */
  arrow: boolean;
  /** The line it was written beside: its strokes, and its typed lines as they read then. */
  strokes: number[];
  typed: { id: number; text: string }[];
}

export interface Companion {
  notes: Note[];
  /**
   * The companion has given feedback on this question before. Its first
   * feedback on a question says that there is no mark scheme to go by.
   */
  looked: boolean;
}

/** A line as it was in the image the companion was sent. */
export interface SentLine {
  strokes: number[];
  typed: { id: number; text: string }[];
}

/** The lines of a page as sent, in the order of their printed numbers: line N is `[N - 1]`. */
export function sentLines(lines: PageLine[], typed: readonly TypedText[]): SentLine[] {
  return lines.map((line) => ({
    strokes: line.strokeIds,
    typed: line.typedIds.map((id) => ({ id, text: typed.find((each) => each.id === id)?.text ?? "" })),
  }));
}

export interface PlacedNote {
  note: Note;
  /** Where its line is now, as [minX, minY, maxX, maxY] in page units. */
  rect: PageLine["rect"];
}

/** The notes whose lines are still as they were, each with where that line is now. */
export function placeNotes(notes: Note[], lines: PageLine[], typed: readonly TypedText[]): PlacedNote[] {
  const placed: PlacedNote[] = [];
  for (const note of notes) {
    const line = lines.find(
      (each) =>
        sameIds(each.strokeIds, note.strokes) &&
        sameIds(
          each.typedIds,
          note.typed.map((one) => one.id),
        ) &&
        note.typed.every((one) => typed.find((now) => now.id === one.id)?.text === one.text),
    );
    if (line) placed.push({ note, rect: line.rect });
  }
  return placed;
}

function sameIds(a: number[], b: number[]): boolean {
  return a.length === b.length && a.every((id) => b.includes(id));
}
