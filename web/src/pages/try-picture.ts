/**
 * A try written on screen, drawn as a picture to be shown and not written on
 * (./PutAwayTry.tsx), and how that picture is cut when the companion's notes
 * go under their lines instead of beside them (board: PracticeRedoPeek).
 */

/** A note beside a line of the picture. The box is its line, in the picture's own pixels. */
export interface PictureNote {
  text: string;
  arrow: boolean;
  number?: number;
  box: [number, number, number, number];
}

/** A try written on screen, as a picture at the size it was written. */
export interface TryPicture {
  blob: Blob;
  url: string;
  width: number;
  height: number;
  notes: PictureNote[];
  /** What the companion last said about the try, in the format of worker/src/app/feedback-format.ts; null when it never looked. */
  said: string | null;
  /** How far in from the picture's left edge the writing starts. */
  inset: number;
  /** Where each line and each part's label is, top and bottom: what the picture may be cut between. */
  rows: [number, number][];
}

export interface Piece {
  /** From where to where down the picture, in its own pixels. */
  from: number;
  to: number;
  /** The notes that go under it. */
  notes: PictureNote[];
}

/** Cuts the picture into the pieces that the notes go between. Without notes it is one piece. */
export function cutForNotes(picture: Pick<TryPicture, "height" | "notes" | "rows">): Piece[] {
  // Rows that overlap from top to bottom are one band: side by side, or written into each other.
  const bands: { top: number; bottom: number; notes: PictureNote[] }[] = [];
  for (const [top, bottom] of [...picture.rows].sort((a, b) => a[0] - b[0])) {
    const last = bands.at(-1);
    if (last && top < last.bottom) last.bottom = Math.max(last.bottom, bottom);
    else bands.push({ top, bottom, notes: [] });
  }
  for (const note of picture.notes) {
    const middle = (note.box[1] + note.box[3]) / 2;
    const band = bands.find((each) => middle >= each.top && middle <= each.bottom) ?? bands.at(-1);
    band?.notes.push(note);
  }
  const pieces: Piece[] = [];
  let from = 0;
  let carried: PictureNote[] = [];
  bands.forEach((band, at) => {
    carried = [...carried, ...band.notes];
    const next = bands[at + 1];
    if (carried.length === 0 && next) return;
    const to = next ? (band.bottom + next.top) / 2 : picture.height;
    pieces.push({ from, to, notes: carried });
    from = to;
    carried = [];
  });
  if (pieces.length === 0) pieces.push({ from: 0, to: picture.height, notes: [] });
  return pieces;
}
