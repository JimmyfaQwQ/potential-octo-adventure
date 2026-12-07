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
  /**
   * Which of the things to look at this note points at, counted from 1, when
   * the reply lists several. The card shows the same number before that
   * sentence, so the two can be matched at a glance. Numbers do this and not
   * colours, because a colour here says who is speaking (docs/design.md).
   */
  number?: number;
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
  /**
   * The last time the companion looked: what it said, and the page as it was
   * then. The next look tells the companion both, so that it can speak about
   * what the student changed and not say the same thing again. A look with
   * nothing changed shows these words again without asking the model.
   */
  last?: LastLook;
}

export interface LastLook {
  /** The companion's whole answer, in the format of worker/src/app/feedback-format.ts. */
  answer: string;
  lines: SentLine[];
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

/** What is different about a page since the companion last saw it. */
export interface Changes {
  /** The printed numbers, in the image being sent now, of the lines that are new or were rewritten. */
  changed: number[];
  /** A line the companion saw then is gone, or reads differently now. */
  removed: boolean;
}

function sameLine(a: SentLine, b: SentLine): boolean {
  return (
    sameIds(a.strokes, b.strokes) &&
    a.typed.length === b.typed.length &&
    a.typed.every((one) => b.typed.some((other) => other.id === one.id && other.text === one.text))
  );
}

/**
 * Compares the page as it was last sent with the page as it is being sent
 * now. A line counts as the same line by what it is made of, as for notes:
 * moving it changes nothing, writing more into it makes it a changed line.
 */
export function changesSince(before: SentLine[], now: SentLine[]): Changes {
  const changed: number[] = [];
  now.forEach((line, index) => {
    if (!before.some((old) => sameLine(old, line))) changed.push(index + 1);
  });
  return { changed, removed: before.some((old) => !now.some((line) => sameLine(old, line))) };
}

function sameIds(a: number[], b: number[]): boolean {
  return a.length === b.length && a.every((id) => b.includes(id));
}

/** A box on the screen: left, top, right, bottom, in CSS pixels. */
export type ScreenBox = [number, number, number, number];

function overlaps(a: ScreenBox, b: ScreenBox): boolean {
  return a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
}

/**
 * How far to move the page up so that no note sits under the companion's
 * card (PROGRESS.md, question C10). The card grows up from the bottom right
 * of the paper, and on a laptop or tablet it covers the notes of the lower
 * lines. Moving the page up, as far as it takes and no further, brings them
 * out; the page never moves so far that a line with a note leaves the top of
 * the paper. When that limit stops it short, the notes that are still covered
 * stay covered: the card's numbers still say which line each sentence is about.
 *
 * Returns the distance in screen pixels, 0 or less (less is up), and
 * whether every note is clear of the card after moving that far.
 */
export function liftClearOfCard(
  notes: ScreenBox[],
  card: ScreenBox,
  paper: ScreenBox,
  margin = 16,
): { lift: number; clear: boolean } {
  const guarded: ScreenBox = [card[0] - margin, card[1] - margin, card[2] + margin, card[3] + margin];
  const covered = notes.filter((note) => overlaps(note, guarded));
  if (covered.length === 0) return { lift: 0, clear: true };
  const wanted = guarded[1] - Math.max(...covered.map((note) => note[3]));
  const highest = Math.min(...notes.map((note) => note[1]));
  const furthest = paper[1] + margin - highest;
  const lift = Math.min(0, Math.max(wanted, furthest));
  return { lift, clear: lift === Math.min(0, wanted) };
}
