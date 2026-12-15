/**
 * The companion's notes on photographed working (docs/decisions.md, "第四步的
 * 界面"): at the place each note is about, the photo gets a short underline
 * and, when there are several things to look at, a number; the note's words
 * are written by hand in the space to the right of the photo, level with
 * that place, with the same number as the sentence in the card. Nothing is
 * written over the student's own writing.
 *
 * The companion gives each place as a page and two ruler marks
 * (companion/instructions.md, `note P Y X:`). The rulers are only on the
 * copy it was shown; the marks are percent of the photo's height and width.
 */
import { readAnswer } from "../look";

export interface PhotoNote {
  /** Which photo, counted from 1. */
  page: number;
  /** Percent of the photo's height, from its top. */
  y: number;
  /** Percent of the photo's width, from its left edge. */
  x: number;
  text: string;
  /**
   * Which of the things to look at this note points at, counted from 1, when
   * the reply lists several: the card shows the same number before that
   * sentence. A note that goes with what works, or with the only thing to
   * look at, has none.
   */
  number?: number;
}

/** The notes of an answer that may still be arriving, in the order they come. */
export function photoNotesOf(answer: string, whole: boolean): PhotoNote[] {
  const { lines } = readAnswer(answer, whole);
  const several = lines.filter((line) => line.tag === "try").length > 1;
  let direction = 0;
  let afterTry = false;
  const notes: PhotoNote[] = [];
  for (const line of lines) {
    if (line.tag !== "note") {
      afterTry = line.tag === "try";
      if (afterTry) direction += 1;
      continue;
    }
    if (!line.spot) continue;
    const { page, y, x } = line.spot;
    // A mark past the end of a ruler is a slip of the pen: the note goes at the edge.
    const note: PhotoNote = {
      page,
      y: Math.min(100, Math.max(0, y)),
      x: Math.min(100, Math.max(0, x)),
      text: line.text,
    };
    if (several && afterTry) note.number = direction;
    notes.push(note);
  }
  return notes;
}

/**
 * Where each note beside a photo starts, in pixels from the photo's top.
 * `wanted[i]` is where note i would start to be level with its place, and
 * `heights[i]` how tall its words are. A note keeps its place unless the one
 * above it reaches down that far; then it starts just under that one, and
 * its number still says which place it belongs to. No note starts above the
 * photo.
 */
export function stackNotes(wanted: readonly number[], heights: readonly number[], gap = 6): number[] {
  const order = wanted.map((_, index) => index).sort((a, b) => (wanted[a] as number) - (wanted[b] as number));
  const tops: number[] = new Array(wanted.length).fill(0);
  let floor = 0;
  for (const index of order) {
    const top = Math.max(wanted[index] as number, floor);
    tops[index] = top;
    floor = top + (heights[index] as number) + gap;
  }
  return tops;
}

/** How a photo and its notes share the space they are given. */
export interface SheetLayout {
  /** The photo's width in pixels. */
  photo: number;
  /** The width of the space for notes to its right; 0 when the notes go under the photo. */
  margin: number;
}

/** Under this much room, a column beside the photo would leave it too small to read: the notes go under it. */
const NARROW = 520;
/** The space between the photo and the notes beside it. */
export const MARGIN_GAP = 14;

/**
 * Sizes a photo for the room there is. A whole page is shown without
 * scrolling where that leaves it readable, which on a laptop also leaves
 * room to its right; the notes take that room, a quarter of the width and
 * between 150 and 210 pixels.
 */
export function sheetLayout(
  room: { width: number; height: number },
  page: { width: number; height: number },
): SheetLayout {
  if (room.width < NARROW) return { photo: Math.max(120, room.width), margin: 0 };
  const margin = Math.round(Math.min(210, Math.max(150, room.width * 0.25)));
  const widest = room.width - margin - MARGIN_GAP;
  const whole = (room.height * page.width) / page.height;
  // Never so small that a line of handwriting cannot be read: then the page scrolls instead.
  const photo = Math.round(Math.min(widest, Math.max(whole, Math.min(widest, 380))));
  return { photo, margin };
}
