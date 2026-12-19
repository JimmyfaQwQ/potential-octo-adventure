import { type RefObject, useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import { aboutWorking } from "worker/src/app/feedback-format";
import {
  changesSince,
  type Note,
  placeNotes,
  type ScreenBox,
  type SentLine,
  sentLines,
} from "../canvas/notes";
import { linesOf, renderPageImage } from "../canvas/page-image";
import { measured } from "../canvas/typed";
import type { OpenInkPage } from "../canvas/useInkPage";
import { fromBoards } from "../copy/practice";
import { type EarlierForLook, look, readAnswer } from "../look";
import { IssueNumber } from "./IssueNumber";
import type { LookSource } from "./look-source";

/**
 * A page written on screen, as the companion's corner looks at it
 * (./look-source.ts): the page is drawn as an image with a number beside
 * every line, and the companion's notes are written beside the lines they
 * name (docs/spec.md, "手写画布": "反馈直接标在学生自己的笔迹旁边").
 *
 * Boards: PracticeFeedback (the notes written out) and PracticeNotes (folded
 * into "note" tags once the card is closed). A note sits beside its line;
 * the underline the boards draw under one number inside a line is not drawn,
 * because on a page written on screen the companion points at a whole line.
 */

const boxOf = (rect: DOMRect): ScreenBox => [rect.left, rect.top, rect.right, rect.bottom];

/**
 * The notes an answer puts on the page it was written about. `sent` are the
 * page's lines as the companion was sent them, by their printed numbers;
 * `whole` is false while the answer is still arriving.
 */
export function notesIn(answer: string, whole: boolean, sent: readonly SentLine[]): Note[] {
  const { lines } = readAnswer(answer, whole);
  const arrow = !lines.some((line) => line.tag === "complete");
  // A note belongs to the line it comes after. With several things to
  // look at, a note takes the number of its own.
  const several = lines.filter((line) => line.tag === "try").length > 1;
  let direction = 0;
  let afterTry = false;
  return lines.flatMap((line) => {
    if (line.tag !== "note") {
      afterTry = line.tag === "try";
      if (afterTry) direction += 1;
      return [];
    }
    const beside = sent[line.line - 1];
    if (!beside) return [];
    const note: Note = { text: line.text, arrow, ...beside };
    if (several && afterTry) note.number = direction;
    return [note];
  });
}

export interface InkLookProps {
  questionId: string;
  ink: OpenInkPage;
  /** Goes up whenever the ink or the typing changed, so the notes find their lines again. */
  changes: number;
  /** The page calls what is put here on every redraw, so the notes follow the paper. */
  follow: RefObject<(() => void) | null>;
  /** Redraws the paper after the companion moved the page. */
  redraw: () => void;
  /** The part of the question the student is on, when it has parts: the companion is told. */
  currentPart?: string;
  /** On a new try: the try before it, for the companion to set this one against. */
  earlier?: EarlierForLook | null;
}

export function useInkLook({
  questionId,
  ink,
  changes,
  follow,
  redraw,
  currentPart,
  earlier,
}: InkLookProps): LookSource {
  const { page, typed, view, companion, changed } = ink;
  const [notes, setNotes] = useState<Note[]>(companion.notes);
  /** Folded notes the student has opened to read again, by their place in `notes`. */
  const [opened, setOpened] = useState<number[]>([]);
  /**
   * The page's change count when the companion last looked. A student often
   * keeps the card and the notes open while changing the working; once the
   * count has moved on, the card offers to look again from where it is,
   * instead of "Back to it" and then "Show my working".
   */
  const changesNow = useRef(changes);
  changesNow.current = changes;
  const lookedAt = useRef(changes);
  const layer = useRef<HTMLDivElement>(null);

  // biome-ignore lint/correctness/useExhaustiveDependencies: `changes` says the page, which is changed in place, is different now
  const placed = useMemo(
    () => placeNotes(notes, linesOf(page, measured(typed.lines)), typed.lines),
    [notes, page, typed, changes],
  );

  /** Puts each note beside its line, wherever the paper has been moved or zoomed to. */
  const place = useCallback(() => {
    const elements = layer.current?.children;
    if (!elements) return;
    placed.forEach(({ rect }, index) => {
      const element = elements[index] as HTMLElement | undefined;
      if (!element) return;
      const [right, middle] = view.toScreen(rect[2], (rect[1] + rect[3]) / 2) as unknown as [number, number];
      const left = right + 14 * view.scale;
      element.style.left = `${left}px`;
      element.style.top = `${middle}px`;
      // The notes are handwriting on the paper, so they grow and shrink with it.
      element.style.setProperty("--note-size", `${26 * view.scale}px`);
    });
  }, [placed, view]);

  // The paper calls `place` whenever it is moved or redrawn. The corner calls
  // it after each time it draws (`drawn` below), not only when the lines
  // moved: folding a note into a tag, or opening one, puts a new element on
  // the page that has no place yet.
  useLayoutEffect(() => {
    follow.current = place;
    place();
  });
  useLayoutEffect(
    () => () => {
      follow.current = null;
    },
    [follow],
  );

  /** Replaces the notes, here and in what gets saved with the page. */
  function keepNotes(next: Note[]) {
    companion.notes = next;
    setNotes(next);
    setOpened([]);
  }

  return {
    reading: fromBoards.reading,
    isEmpty: () => page.isEmpty() && typed.lines.length === 0,
    // On a new try, feedback on the try before it counts: the question is not new to the companion.
    looked: () => companion.looked || Boolean(earlier?.said),
    lastAnswer: () => companion.last?.answer,

    async begin() {
      const typedNow = typed.lines;
      lookedAt.current = changesNow.current;
      const image = await renderPageImage(page, { typed: measured(typedNow) });
      if (!image) return "empty";
      // The companion's line numbers mean the lines as they are in this image.
      // The student may go on writing while it reads.
      const sent = sentLines(image.lines, typedNow);

      // A second look tells the companion what it said last time and which
      // lines are new or changed, so it speaks about the change (docs/spec.md,
      // "反馈"). With nothing changed it is not asked at all: "页面没有改动时再点，
      // 伴侣复述上次的反馈".
      const last = companion.last;
      const since = last ? changesSince(last.lines, sent) : null;
      if (last && since && since.changed.length === 0 && !since.removed) return { same: last.answer };
      const sinceLast = last && since ? { answer: last.answer, ...since } : null;
      // "The companion may make one comparison with last time": once it has, the earlier try stays put away.
      const compared = last !== undefined && /^last_time:/m.test(last.answer);

      // The notes from the last look were about the page as it was then. They
      // come off while the companion reads, and stay off once it has answered.
      // A look that is cancelled or fails puts them back, since nothing replaced them.
      const before = companion.notes;
      keepNotes([]);
      let shown = "";
      return {
        send: (signal, onAnswer) =>
          look(
            questionId,
            image.blob,
            sinceLast,
            currentPart,
            signal,
            (answer) => {
              onAnswer(answer);
              const arrived = notesIn(answer, false, sent);
              // A first note gets its number only once a second thing to look at has arrived.
              const now = arrived.map((note) => note.number ?? 0).join();
              if (now !== shown || arrived.length === 0) {
                shown = now;
                setNotes(arrived);
              }
            },
            compared ? null : earlier,
          ),
        end(answer) {
          if (answer === null) {
            keepNotes(before);
          } else {
            const { shape } = readAnswer(answer, true);
            keepNotes(notesIn(answer, true, sent));
            if (aboutWorking(shape)) companion.looked = true;
            // What the site said about safety is not something to say again, and a
            // page read as empty has nothing to compare the next one with.
            companion.last = shape === "safety" || shape === "empty" ? undefined : { answer, lines: sent };
          }
          changed();
        },
      };
    },

    changedSinceLook: changes !== lookedAt.current,

    notes: (unfolded) => (
      <div ref={layer} className="notes-layer">
        {placed.map(({ note }, index) => {
          const key = `${note.strokes.join(",")}|${note.typed.map((each) => each.id).join(",")}|${note.text}`;
          const words = (
            <>
              {note.arrow ? "← " : ""}
              {note.number !== undefined && <IssueNumber number={note.number} />}
              {note.text}
            </>
          );
          if (unfolded) {
            return (
              <span key={key} className="paper-note">
                {words}
              </span>
            );
          }
          const isOpen = opened.includes(index);
          return (
            <button
              key={key}
              type="button"
              className={isOpen ? "paper-note paper-note-open" : "note-tag"}
              // Open, the note's own words are its name, so they are read out.
              aria-label={isOpen ? undefined : fromBoards.noteTagLabel}
              aria-expanded={isOpen}
              onClick={() => setOpened(isOpen ? opened.filter((each) => each !== index) : [...opened, index])}
            >
              {isOpen ? words : fromBoards.noteTag}
            </button>
          );
        })}
      </div>
    ),

    drawn: place,

    clearNotes:
      placed.length > 0
        ? () => {
            keepNotes([]);
            changed();
          }
        : undefined,

    noteBoxes: () => Array.from(layer.current?.children ?? [], (note) => boxOf(note.getBoundingClientRect())),
    box: () => (layer.current ? boxOf(layer.current.getBoundingClientRect()) : null),
    lift(pixels) {
      view.pan(0, pixels);
      redraw();
    },
  };
}
