import { type RefObject, useState } from "react";
import type { WorkingView } from "worker/src/app/working-store";
import type { ScreenBox } from "../canvas/notes";
import { drafts as deskDrafts } from "../copy/desk";
import { fromBoards } from "../copy/practice";
import { type EarlierForLook, look, readAnswer } from "../look";
import type { LookSource } from "./look-source";
import { type PhotoNote, photoNotesOf } from "./photo-notes";

/**
 * Photographed working, as the companion's corner looks at it
 * (./look-source.ts). The photos are on the backend with the copies the
 * companion is shown, so a look sends nothing but the asking. What the
 * companion said is kept with the question, with which photos it saw: while
 * the photos are still those, its notes stay on them, and asking again says
 * the same again without a look being used.
 *
 * The notes are drawn by the page with the photos (./PhotoWorking.tsx), not
 * by the corner: they belong to each photo's own space.
 */

const boxOf = (rect: DOMRect): ScreenBox => [rect.left, rect.top, rect.right, rect.bottom];

export interface PhotoLookProps {
  questionId: string;
  /** The photos that have arrived, and what the companion last said about them. */
  working: WorkingView;
  /** Told what the companion has just said about the photos as they are now. */
  onAnswered: (answer: string) => void;
  /** The part of the question the student is on, when it has parts: the companion is told. */
  currentPart?: string;
  /** The companion has given feedback on this question's working on screen. */
  lookedOnScreen: boolean;
  /** The box the photos scroll in, with the notes on and beside them. */
  area: RefObject<HTMLDivElement | null>;
  /** On a new try: the try before it, when that one was written on screen. An earlier try on paper is with the backend. */
  earlier?: EarlierForLook | null;
}

export function usePhotoLook({
  questionId,
  working,
  onAnswered,
  currentPart,
  lookedOnScreen,
  area,
  earlier,
}: PhotoLookProps): { source: LookSource; notes: PhotoNote[] } {
  /** The answer as it arrives, while the companion is reading. */
  const [arriving, setArriving] = useState<string | null>(null);
  const { pages, look: last } = working;

  const notes =
    arriving !== null ? photoNotesOf(arriving, false) : last?.current ? photoNotesOf(last.answer, true) : [];

  const source: LookSource = {
    reading: pages.length > 1 ? deskDrafts.readingPages : fromBoards.onPaper.reading,
    isEmpty: () => pages.length === 0,
    looked: () => last !== null || lookedOnScreen,

    async begin() {
      if (pages.length === 0) return "empty";
      // "页面没有改动时再点，伴侣复述上次的反馈": the photos are the ones it saw.
      if (last?.current) return { same: last.answer };
      setArriving("");
      return {
        send: (signal, onAnswer) =>
          look(
            questionId,
            "paper",
            null,
            currentPart,
            signal,
            (answer) => {
              setArriving(answer);
              onAnswer(answer);
            },
            // Once the companion has set the two tries side by side, the earlier one stays put away.
            last && /^last_time:/m.test(last.answer) ? null : earlier,
          ),
        end(answer) {
          setArriving(null);
          // Kept as the backend keeps it: what the site said about safety is
          // not something to say again, and a page read as empty leaves
          // nothing to compare the next photos with.
          const shape = answer === null ? null : readAnswer(answer, true).shape;
          if (answer !== null && shape !== "safety" && shape !== "empty") onAnswered(answer);
        },
      };
    },

    // New photos are looked at as soon as they are in, so an open card never lags behind them.
    changedSinceLook: false,
    notes: () => null,

    noteBoxes: () =>
      Array.from(area.current?.querySelectorAll(".photo-mark, .photo-note") ?? [], (note) =>
        boxOf(note.getBoundingClientRect()),
      ),
    box: () => (area.current ? boxOf(area.current.getBoundingClientRect()) : null),
    // The photos scroll in their box; the space under the last one is what lets them come up.
    lift: (pixels) => area.current?.scrollBy({ top: -pixels }),
  };

  return { source, notes };
}
