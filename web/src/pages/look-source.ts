import type { ReactNode } from "react";
import type { ScreenBox } from "../canvas/notes";
import type { LookResult } from "../look";

/**
 * What the companion's corner (./Companion.tsx) needs of the working it
 * looks at. The corner is the same whether the working is a page written on
 * screen (./InkLook.tsx) or photos of paper (./PhotoLook.tsx): the button,
 * the reading, the card. What differs is what is sent, where the notes go
 * and how the working is moved out from under the card, and each kind of
 * working answers those for itself.
 */
export interface LookSource {
  /** What the corner says while the companion reads (boards: PracticeReading, PaperReading). */
  reading: string;
  /** Nothing for the companion to look at yet. */
  isEmpty: () => boolean;
  /**
   * The companion has given feedback on this working before. Its first
   * feedback on a question says that there is no mark scheme to go by.
   */
  looked: () => boolean;
  /** What the companion said the last time it looked at this working, when that is kept with it. */
  lastAnswer?: () => string | undefined;
  /**
   * Gets a look ready. "empty": there turned out to be nothing to send.
   * `same`: nothing has changed since the companion last looked, and this is
   * what it said then; no look is used. Otherwise the look, ready to go out.
   */
  begin: () => Promise<"empty" | { same: string } | Begun>;
  /** The working has changed since the companion last looked: a card that is still open offers to look again. */
  changedSinceLook: boolean;
  /**
   * The companion's notes, where the corner draws them. `unfolded`: it is
   * reading or has just spoken, and the notes are written out.
   */
  notes: (unfolded: boolean) => ReactNode;
  /**
   * Called after the corner has drawn, every time: a note it has just drawn
   * for the first time, or folded into a tag, has no place on the working yet.
   */
  drawn?: () => void;
  /** "Clear the notes", while there are notes that can be cleared. */
  clearNotes?: () => void;
  /** Where each note is on the screen now, and the box of the working they are on: for keeping notes out from under the card. */
  noteBoxes: () => ScreenBox[];
  box: () => ScreenBox | null;
  /** Moves the working up by this many screen pixels; `pixels` is 0 or less. */
  lift: (pixels: number) => void;
}

/** A look that is ready to go out. */
export interface Begun {
  /** Sends the working. `onAnswer` gets the whole answer so far each time more of it arrives. */
  send: (signal: AbortSignal, onAnswer: (answerSoFar: string) => void) => Promise<LookResult>;
  /**
   * The look is over. `answer` is the whole answer when it is one the page
   * shows; null when the look was cancelled or failed, which puts back what
   * was on the working before it.
   */
  end: (answer: string | null) => void;
}
