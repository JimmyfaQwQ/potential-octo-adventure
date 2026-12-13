import { type RefObject, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { directionsOf } from "worker/src/app/feedback-format";
import { api } from "../api";
import {
  changesSince,
  liftClearOfCard,
  type Note,
  placeNotes,
  type ScreenBox,
  sentLines,
} from "../canvas/notes";
import { linesOf, renderPageImage } from "../canvas/page-image";
import { measured } from "../canvas/typed";
import type { OpenInkPage } from "../canvas/useInkPage";
import { PRODUCT_NAME } from "../config";
import { changedFromBoards, drafts, fromBoards } from "../copy/practice";
import { look, readAnswer } from "../look";
import "./Companion.css";
import { SchemeAsk } from "./SchemeLine";
import {
  EndAttempt,
  linesFor,
  RevealPoint,
  type SchemeLineShown,
  type SchemeReady,
  Skipped,
  StuckMenu,
} from "./Stuck";

/**
 * The companion's corner of the question page, and its notes on the paper
 * (docs/spec.md, "伴侣的角落", "反馈", "等待").
 *
 * Boards: Practice (the button), PracticeReading and PracticeReading2 (it is
 * reading), PracticeFeedback, PracticeOffTrack and PracticeComplete (what it
 * says), PracticeNotes (its notes folded away), ReadFail, TapEmpty,
 * CeilingNear and CeilingHit. "Stuck?" beside the button, and what its menu
 * opens, are drawn in ./Stuck.tsx; when each shows is decided here.
 *
 * Who speaks: the companion says what it sees in the working, in its own
 * card. That it could not finish, that today's looks are used up, and what
 * to do when someone may be in danger are said by the site, in a white card
 * marked "From [Name]" (docs/decisions.md, "谁在说话").
 *
 * Left out because their features are not built yet: Explore this concept,
 * Another way to see it, Didn't help, and the links on CeilingHit. A note
 * sits beside its line;
 * the underline the boards draw under one number inside a line is not drawn,
 * because the companion can only point at a whole line.
 */

type Corner =
  | { at: "idle" }
  /** The page has been sent. `answer` is what has arrived so far. */
  | { at: "reading"; answer: string }
  /**
   * `firstLook`: the companion's first feedback on this question. `near`:
   * the site's heads-up is due. `ownReading`: the question had no mark scheme
   * when the page was sent, so what came back is the companion's own reading
   * of what the question wants (board: NoScheme).
   */
  | { at: "answer"; answer: string; firstLook: boolean; near: boolean; ownReading: boolean }
  | { at: "failed" }
  | { at: "ceiling" }
  /** Nothing on the page: the companion asks instead of reading. No look is used. */
  | { at: "empty" }
  /** Nothing changed since the last look: its words are shown again. No look is used. */
  | { at: "same"; answer: string }
  /** The Stuck menu is open (board: PracticeStuckOpen). */
  | { at: "stuck" }
  /** One line of the mark scheme (board: RevealPoint). `shown` is which, counted from 1. */
  | { at: "line"; lines: SchemeLineShown[]; shown: number }
  /** Asked before the whole mark scheme is shown, which ends the try (board: EndAttempt). */
  | { at: "end" }
  /** Just skipped (board: PracticeSkip). */
  | { at: "skipped" }
  /** A skip did not go through, or the mark scheme could not be fetched. The site says so. */
  | { at: "stuck-failed" };

/** Kept in this browser: the day the site last gave its "a few more times today" heads-up. */
const NEAR_SAID = "ceiling-near-said";

function nearSaidToday(): boolean {
  try {
    return localStorage.getItem(NEAR_SAID) === new Date().toDateString();
  } catch {
    return false;
  }
}

function rememberNearSaid() {
  try {
    localStorage.setItem(NEAR_SAID, new Date().toDateString());
  } catch {
    // Without storage the heads-up may be given again today.
  }
}

/** A direction is written to follow "One thing to try:", so it starts in lower case. Quoted alone, it is a sentence. */
function sentence(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** The small number that ties a sentence in the card to its note on the paper. */
function IssueNumber({ number }: { number: number }) {
  return <span className="issue-number">{number}</span>;
}

export interface CompanionProps {
  questionId: string;
  ink: OpenInkPage;
  /** Today's looks were already used up when the page opened. */
  ceilingReached: boolean;
  /** Goes up whenever the ink or the typing changed, so the notes find their lines again. */
  changes: number;
  /** The page calls what is put here on every redraw, so the notes follow the paper. */
  follow: RefObject<(() => void) | null>;
  /** Another card is using the bottom left corner. */
  cornerTaken: boolean;
  /** Redraws the paper after the companion moved the page. */
  redraw: () => void;
  /** The part of the question the student is on, when it has parts: the companion is told. */
  currentPart?: string;
  /** The part after the one the student is on, when the question has one. */
  nextPart?: string;
  /** Starts that part on the page. */
  onNextPart?: () => void;
  /**
   * Whether the question's mark scheme is with it: "with" once its marking
   * points are read, which is when the companion is shown them; "coming"
   * while one is on its way in or being read; "without" otherwise; and
   * "said-none" when there is none and the student has said they have none
   * for the question's paper, so it is not said to them again.
   */
  scheme: "with" | "coming" | "without" | "said-none";
  /** Opens the chooser for the question's mark scheme, while it can be brought. */
  onAddScheme?: () => void;
  /** For a question cut from a paper: the student says they have no mark scheme for that paper. */
  onNoSchemeForPaper?: () => void;
  /** Whether a line of the question's mark scheme can be shown, and whether its pages can (./Stuck.tsx). */
  schemeLines: SchemeReady;
  schemeWhole: SchemeReady;
  /** The question is marked as skipped. */
  skipped: boolean;
  /** Marks the question as skipped, or takes the mark off. Resolves to whether that went through. */
  onSkip: (skip: boolean) => Promise<boolean>;
  /** Where "Back to the desk" goes after a skip: the desk, or the paper the question was cut from. */
  deskPath: string;
}

export function Companion({
  questionId,
  ink,
  ceilingReached,
  changes,
  follow,
  cornerTaken,
  redraw,
  currentPart,
  nextPart,
  onNextPart,
  scheme,
  onAddScheme,
  onNoSchemeForPaper,
  schemeLines,
  schemeWhole,
  skipped,
  onSkip,
  deskPath,
}: CompanionProps) {
  const navigate = useNavigate();
  const { page, typed, view, companion, changed } = ink;
  const [corner, setCorner] = useState<Corner>({ at: "idle" });
  const [notes, setNotes] = useState<Note[]>(companion.notes);
  /** Folded notes the student has opened to read again, by their place in `notes`. */
  const [opened, setOpened] = useState<number[]>([]);
  const [reached, setReached] = useState(ceilingReached);
  /** "I don't have one", in the frame that says there is no mark scheme: it is put away. */
  const [ownPutAway, setOwnPutAway] = useState(false);
  const cancel = useRef<AbortController | null>(null);
  /** "Show it" has been pressed and the try is being ended. */
  const [ending, setEnding] = useState(false);
  /**
   * How far into each part's marking points the student has been shown, by
   * the part's label. The card opens again on the line they left it at:
   * nothing more of the mark scheme shows without "Show the next line".
   */
  const seenLines = useRef(new Map<string, number>());
  /**
   * The page's change count when the companion last looked. A student often
   * keeps the card and the notes open while changing the working; once the
   * count has moved on, the card offers to look again from where it is,
   * instead of "Back to it" and then "Show my working".
   */
  const changesNow = useRef(changes);
  changesNow.current = changes;
  const lookedAt = useRef(changes);
  /**
   * The feedback card's length. "auto" until the answer is whole; "short"
   * when moving the page alone cannot bring every note out from under the
   * full card (PROGRESS.md, C10); "full" once the student opens it again.
   */
  const [cardSize, setCardSize] = useState<"auto" | "short" | "full">("auto");
  const layer = useRef<HTMLDivElement>(null);

  // While the companion is reading or has just spoken, its notes are written
  // out on the paper. Afterwards each folds into a "note" tag on its line.
  const unfolded = corner.at === "reading" || corner.at === "answer" || corner.at === "same";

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

  // What a screen reader hears. One region that is always on the page, so the
  // change is announced: "Reading…" while the companion reads, then the card's
  // words once the answer is whole, not word by word as it streams in.
  const cornerRef = useRef<HTMLDivElement>(null);
  const [announcement, setAnnouncement] = useState("");
  const lastState = useRef<Corner["at"] | undefined>(undefined);
  useLayoutEffect(() => {
    const element = cornerRef.current;
    if (!element) return;
    if (corner.at === "idle") {
      setAnnouncement("");
    } else if (corner.at === "reading") {
      setAnnouncement(fromBoards.reading);
    } else {
      const words = Array.from(element.querySelectorAll("p, h2"), (each) => each.textContent?.trim() ?? "");
      setAnnouncement(words.filter((each) => each !== "").join(" "));
    }
    // The button that was pressed has just gone with the state it belonged
    // to. Put the focus on the new state's first button instead of letting it
    // fall back to the page, but never take it from somewhere the student put
    // it, and only on a real change of state: not when the page first opens.
    const changed = lastState.current !== undefined && lastState.current !== corner.at;
    lastState.current = corner.at;
    if (!changed) return;
    const lost = document.activeElement === null || document.activeElement === document.body;
    if (!lost) return;
    // A card takes the focus itself, without scrolling: focusing its button
    // would scroll a long card to the end and hide the start of the answer.
    // From the card, Tab goes on to its buttons.
    const card = element.querySelector<HTMLElement>(".companion-card, .site-card, .stuck-card");
    if (card) {
      card.tabIndex = -1;
      card.focus({ preventScroll: true });
    } else {
      element.querySelector<HTMLElement>("button, a")?.focus();
    }
  }, [corner.at]);

  // After every render, not only when the lines moved: folding a note into a
  // tag, or opening one, puts a new element on the page that has no place yet.
  useLayoutEffect(() => {
    follow.current = place;
    place();
  });

  // Once the answer is whole (or said again), move the page up if the card
  // covers any of its notes (PROGRESS.md, C10). Only then: moving the page
  // while the words still arrive would make it jump under the student's eyes.
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs when the corner reaches an answer, after the notes are placed
  useLayoutEffect(() => {
    if (corner.at !== "answer" && corner.at !== "same") {
      setCardSize("auto");
      return;
    }
    if (cardSize === "full") return;
    const notesLayer = layer.current;
    const card = cornerRef.current?.querySelector(".companion-card");
    if (!notesLayer || !card) return;
    const box = (rect: DOMRect): ScreenBox => [rect.left, rect.top, rect.right, rect.bottom];
    const notes = Array.from(notesLayer.children, (note) => box(note.getBoundingClientRect()));
    const { lift, clear } = liftClearOfCard(
      notes,
      box(card.getBoundingClientRect()),
      box(notesLayer.getBoundingClientRect()),
    );
    // First try the card as it is. If the notes cannot all come out from
    // under it, make it short and try again (this effect runs once more).
    if (!clear && cardSize === "auto") {
      setCardSize("short");
      return;
    }
    if (lift < 0) {
      view.pan(0, lift);
      redraw();
    }
  }, [corner.at, cardSize]);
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

  async function show() {
    if (page.isEmpty() && typed.lines.length === 0) {
      setCorner({ at: "empty" });
      return;
    }
    if (reached) {
      setCorner({ at: "ceiling" });
      return;
    }
    const typedNow = typed.lines;
    lookedAt.current = changesNow.current;
    const image = await renderPageImage(page, { typed: measured(typedNow) });
    if (!image) {
      setCorner({ at: "empty" });
      return;
    }
    // The companion's line numbers mean the lines as they are in this image.
    // The student may go on writing while it reads.
    const sent = sentLines(image.lines, typedNow);
    const firstLook = !companion.looked;
    // As it stands now, when the page goes out: the backend sends the mark scheme along when it has it.
    const ownReading = scheme === "without";

    // A second look tells the companion what it said last time and which
    // lines are new or changed, so it speaks about the change (docs/spec.md,
    // "反馈"). With nothing changed it is not asked at all: "页面没有改动时再点，
    // 伴侣复述上次的反馈".
    const last = companion.last;
    const changes = last ? changesSince(last.lines, sent) : null;
    if (last && changes && changes.changed.length === 0 && !changes.removed) {
      setCorner({ at: "same", answer: last.answer });
      return;
    }
    const sinceLast = last && changes ? { answer: last.answer, ...changes } : null;

    const notesIn = (answer: string, whole: boolean): Note[] => {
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
    };

    // The notes from the last look were about the page as it was then. They
    // come off while the companion reads, and stay off once it has answered.
    // A look that is cancelled or fails puts them back, since nothing replaced them.
    const before = companion.notes;
    keepNotes([]);
    const controller = new AbortController();
    cancel.current = controller;
    setCorner({ at: "reading", answer: "" });

    let latest = "";
    let shown = "";
    const result = await look(questionId, image.blob, sinceLast, currentPart, controller.signal, (answer) => {
      latest = answer;
      setCorner({ at: "reading", answer });
      const arrived = notesIn(answer, false);
      // A first note gets its number only once a second thing to look at has arrived.
      const now = arrived.map((note) => note.number ?? 0).join();
      if (now !== shown || arrived.length === 0) {
        shown = now;
        setNotes(arrived);
      }
    });
    cancel.current = null;

    if (result.kind === "done" && readAnswer(latest, true).shape) {
      const { shape } = readAnswer(latest, true);
      keepNotes(notesIn(latest, true));
      if (shape === "direction" || shape === "complete") companion.looked = true;
      // What the site said about safety is not something to say again, and a
      // page read as empty has nothing to compare the next one with.
      companion.last = shape === "safety" || shape === "empty" ? undefined : { answer: latest, lines: sent };
      const near = result.near && !nearSaidToday();
      if (near) rememberNearSaid();
      if (result.reached) setReached(true);
      setCorner({ at: "answer", answer: latest, firstLook, near, ownReading });
    } else if (result.kind === "ceiling") {
      keepNotes(before);
      setReached(true);
      setCorner({ at: "ceiling" });
    } else if (result.kind === "cancelled") {
      keepNotes(before);
      setCorner({ at: "idle" });
    } else {
      // The companion could not finish, or what came back was not an answer it is allowed to give.
      keepNotes(before);
      setCorner({ at: "failed" });
    }
    changed();
  }

  const backToIt = () => setCorner({ at: "idle" });

  // The Stuck menu closes on Escape and on a press anywhere outside the corner, like any menu.
  const menuOpen = corner.at === "stuck";
  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setCorner({ at: "idle" });
    };
    const onPress = (event: PointerEvent) => {
      if (event.target instanceof Node && cornerRef.current?.contains(event.target)) return;
      setCorner({ at: "idle" });
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", onPress, true);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", onPress, true);
    };
  }, [menuOpen]);

  // The student wrote on a question they had just skipped: it is not skipped any more, and the card that said so goes.
  useEffect(() => {
    if (!skipped) setCorner((now) => (now.at === "skipped" ? { at: "idle" } : now));
  }, [skipped]);

  /** "Skip for now": the question stays as it is and is marked as skipped (docs/spec.md, "卡住了"). */
  async function skip() {
    setCorner((await onSkip(true)) ? { at: "skipped" } : { at: "stuck-failed" });
  }

  /** "Show one line of the mark scheme": the marking points of the part the student is on, one at a time. */
  async function showLine() {
    try {
      const response = await api.questions[":id"].scheme.$get({ param: { id: questionId } });
      if (!response.ok) throw new Error("the mark scheme could not be fetched");
      const { parts } = await response.json();
      const lines = linesFor(parts ?? [], currentPart);
      if (lines.length === 0) throw new Error("the mark scheme has no lines");
      const shown = Math.min(seenLines.current.get(currentPart ?? "") ?? 1, lines.length);
      seenLines.current.set(currentPart ?? "", shown);
      setCorner({ at: "line", lines, shown });
    } catch {
      setCorner({ at: "stuck-failed" });
    }
  }

  /**
   * Ends the try and goes to the working beside the mark scheme (board:
   * MarkSchemeView). Leaving this page sends whatever of the working has not
   * been saved yet (../canvas/useInkPage.ts).
   */
  async function showWhole() {
    setEnding(true);
    try {
      const response = await api.questions[":id"].end.$post({ param: { id: questionId } });
      if (!response.ok) throw new Error("the try could not be ended");
      navigate(`/questions/${questionId}/mark-scheme`);
    } catch {
      setEnding(false);
      setCorner({ at: "stuck-failed" });
    }
  }

  /**
   * Board: PracticeComplete. After "Nothing I'd change" the working can be
   * laid beside the mark scheme. That shows the marking of every part and
   * ends the try, so with parts still to come the student is asked first;
   * on the last part, or a question without parts, it opens at once
   * (docs/decisions.md, 2026-12-14). Greyed while there is no mark scheme to
   * show, like the menu's items.
   */
  const compare = (
    <button
      className="companion-link companion-compare"
      type="button"
      aria-disabled={schemeWhole !== "ready" || ending || undefined}
      onClick={
        schemeWhole !== "ready" || ending
          ? undefined
          : () => (nextPart ? setCorner({ at: "end" }) : void showWhole())
      }
    >
      {fromBoards.compare}
    </button>
  );

  /**
   * Board: PracticeComplete, "That's it for now": back to the desk. Pressed
   * on the question's last part, or on a question without parts, it also
   * means the question is done (docs/decisions.md: "一道题在两种情况下算做完"),
   * and the desk puts it under Earlier. With parts still to come the student
   * is only stopping for now. The desk is shown either way: if the backend
   * did not hear, the question simply stays on it.
   */
  async function thatsIt() {
    if (!nextPart) {
      await api.questions[":id"].done.$post({ param: { id: questionId } }).catch(() => undefined);
    }
    navigate("/desk");
  }
  const thatsItButton = (
    <button className="companion-secondary" type="button" onClick={() => void thatsIt()}>
      {fromBoards.thatsItForNow}
    </button>
  );

  /** Board: PracticeStuckOpen. The two buttons the corner has while nothing else is in it. */
  const cornerButtons = (open: boolean) => (
    <div className="corner-row">
      <button
        className="stuck-open"
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setCorner(open ? { at: "idle" } : { at: "stuck" })}
      >
        {fromBoards.stuck.title}
      </button>
      <button className="show-working" type="button" onClick={() => void show()}>
        <span className={reached ? "corner-dot corner-dot-hollow" : "corner-dot"} aria-hidden="true" />
        {fromBoards.showWorking}
      </button>
    </div>
  );

  function clearNotes() {
    keepNotes([]);
    changed();
  }

  const backButton = (
    <button className="companion-primary" type="button" onClick={backToIt}>
      {fromBoards.backToIt}
    </button>
  );

  /** On a card that is still open after the working changed: look at the page as it is now. */
  const lookAgain = changes !== lookedAt.current && !reached && (
    <button className="companion-secondary" type="button" onClick={() => void show()}>
      {fromBoards.showWorking}
    </button>
  );

  /** A card in the site's voice. */
  const siteCard = (title: string | null, sentences: string[], actions: React.ReactNode) => (
    <section className="site-card" aria-label={`From ${PRODUCT_NAME}`}>
      <div className="site-card-from">From {PRODUCT_NAME}</div>
      {title && <h2>{title}</h2>}
      {sentences.map((sentence) => (
        <p key={sentence}>{sentence}</p>
      ))}
      <div className="companion-actions">{actions}</div>
    </section>
  );

  const siteBack = (
    <button className="site-card-primary" type="button" onClick={backToIt}>
      {fromBoards.backToIt}
    </button>
  );

  const emptyCard = (
    <div className="empty-bubble-row">
      <div className="empty-bubble">
        <p>{fromBoards.emptyPage.question}</p>
        <div className="companion-actions">
          <button className="empty-bubble-answer" type="button" onClick={() => setCorner({ at: "stuck" })}>
            {fromBoards.emptyPage.aBitStuck}
          </button>
          <button className="empty-bubble-answer" type="button" onClick={backToIt}>
            {fromBoards.emptyPage.justThinking}
          </button>
        </div>
      </div>
      <span className="corner-dot corner-dot-large" aria-hidden="true" />
    </div>
  );

  function cornerContent() {
    if (corner.at === "idle") return cornerButtons(false);

    if (corner.at === "stuck") {
      return (
        <>
          <StuckMenu
            lines={schemeLines}
            whole={schemeWhole}
            onSkip={() => void skip()}
            onLine={() => void showLine()}
            onWhole={() => setCorner({ at: "end" })}
          />
          {cornerButtons(true)}
        </>
      );
    }

    if (corner.at === "line") {
      const { lines, shown } = corner;
      const next = () => {
        seenLines.current.set(currentPart ?? "", shown + 1);
        setCorner({ at: "line", lines, shown: shown + 1 });
      };
      return (
        <RevealPoint
          line={lines[shown - 1] as SchemeLineShown}
          number={shown}
          of={lines.length}
          onNext={shown < lines.length ? next : undefined}
          onBack={backToIt}
        />
      );
    }

    if (corner.at === "end") {
      return <EndAttempt busy={ending} onShow={() => void showWhole()} onKeep={backToIt} />;
    }

    if (corner.at === "skipped") {
      return (
        <Skipped
          backTo={deskPath}
          onUndo={() =>
            void onSkip(false).then((undone) => setCorner({ at: undone ? "idle" : "stuck-failed" }))
          }
        />
      );
    }

    if (corner.at === "stuck-failed") return siteCard(null, [drafts.stuckFailed], siteBack);

    if (corner.at === "reading") {
      const first = readAnswer(corner.answer, false).lines.find(
        (line) => line.tag !== "note" && line.tag !== "desk" && line.tag !== "safety" && line.tag !== "empty",
      );
      // Board PracticeReading: nothing has arrived yet, and the student can still cancel.
      if (!first) {
        return (
          <div className="reading-pill">
            <span className="corner-dot" aria-hidden="true" />
            {fromBoards.reading}
            <button className="reading-cancel" type="button" onClick={() => cancel.current?.abort()}>
              {fromBoards.cancel}
            </button>
          </div>
        );
      }
      // Board PracticeReading2: the first sentence is here, more is coming.
      return (
        <section className="companion-card" aria-label={fromBoards.companionLabel}>
          <div className="companion-said">
            <span className="corner-dot" aria-hidden="true" />
            <p>{first.text}</p>
          </div>
          <p className="companion-more" role="img" aria-label={fromBoards.moreIsComing}>
            <span />
            <span />
            <span />
          </p>
        </section>
      );
    }

    if (corner.at === "failed") {
      return siteCard(
        null,
        [changedFromBoards.readFail, fromBoards.readFail.unchanged],
        <>
          <button className="site-card-primary" type="button" onClick={() => void show()}>
            {fromBoards.readFail.tryAgain}
          </button>
          <button className="site-card-quiet" type="button" onClick={backToIt}>
            {fromBoards.readFail.notNow}
          </button>
        </>,
      );
    }

    if (corner.at === "ceiling") {
      return siteCard(
        fromBoards.ceilingHit.title,
        [fromBoards.ceilingHit.body, fromBoards.ceilingHit.unchanged],
        siteBack,
      );
    }

    if (corner.at === "empty") return emptyCard;

    if (corner.at === "same") {
      // Board: SamePage. The direction is what the student was left with; a
      // reply without one is quoted whole.
      const { lines: last, shape: lastShape } = readAnswer(corner.answer, true);
      const directions = directionsOf(last);
      const whole = last.find((line) => line.tag !== "note" && line.tag !== "desk");
      return (
        <section className="companion-card" aria-label={fromBoards.companionLabel}>
          <div className="companion-said">
            <span className="corner-dot" aria-hidden="true" />
            <p>{fromBoards.samePage}</p>
          </div>
          {directions.map((direction) => (
            <p className="companion-sentence" key={direction.number}>
              {directions.length > 1 && <IssueNumber number={direction.number} />}“{sentence(direction.text)}”
            </p>
          ))}
          {directions.length === 0 && whole && "text" in whole && (
            <p className="companion-sentence">“{sentence(whole.text)}”</p>
          )}
          {/* The board draws this card for a direction only. When what still
              stands is "Nothing I'd change", the way out that PracticeComplete
              gave stays: otherwise one "Back to it" loses it for good. */}
          <div className="companion-actions">
            {backButton}
            {lookAgain}
            {lastShape === "complete" && thatsItButton}
            {lastShape === "complete" && compare}
          </div>
        </section>
      );
    }

    const { lines, shape } = readAnswer(corner.answer, true);
    const text = (tag: string) => {
      const line = lines.find((each) => each.tag === tag);
      return line && "text" in line ? line.text : "";
    };

    if (shape === "empty") return emptyCard;
    if (shape === "safety") return siteCard(null, [drafts.safety], siteBack);

    const said = shape === "direction" ? text("good") : text(shape ?? "");
    const ownReading =
      corner.firstLook && corner.ownReading && (shape === "direction" || shape === "complete");
    const directions = directionsOf(lines);
    const short = cardSize === "short";
    return (
      <>
        <section
          className={short ? "companion-card companion-card-short" : "companion-card"}
          aria-label={fromBoards.feedbackLabel}
        >
          {/*
            Board: NoScheme, which has this sentence as a line of the card and
            "Add the mark scheme" among its buttons. Here the sentence and its
            two answers are one frame inside the card, the same frame as "Got
            the mark scheme?", at the top of the card (the owner's calls,
            2026-12-11 and 13): what the companion says about the working and
            the buttons for what to do next stay together under it, and those
            buttons stay the ones about the working.
            "I don't have one" puts the frame away; for a question cut from a
            paper it is kept with the paper, so its other questions leave the
            frame out too.
          */}
          {ownReading && scheme === "without" && !ownPutAway && (
            <SchemeAsk
              text={fromBoards.noMarkScheme}
              add={fromBoards.addMarkScheme}
              onAdd={onAddScheme}
              later={drafts.noScheme}
              onLater={() => {
                setOwnPutAway(true);
                onNoSchemeForPaper?.();
              }}
            />
          )}
          <div className="companion-said">
            <span className="corner-dot" aria-hidden="true" />
            <p>{said}</p>
          </div>
          {/* One thing to look at reads as on the boards: "One thing to try: …".
              Several each get a number, which the note beside that line on the
              paper carries too, then the part and the sentence itself. They do
              not each start "One thing to try": two of those in a row read as
              if there were one (PROGRESS.md, interface review, item 4). The
              short card writes them the same way, on one line each; the whole
              sentence is still there for a screen reader, and "Read it all"
              shows it. */}
          {directions.map((direction) =>
            short || directions.length > 1 ? (
              <p
                className={short ? "companion-sentence companion-line" : "companion-sentence"}
                key={direction.number}
              >
                {directions.length > 1 && <IssueNumber number={direction.number} />}
                {direction.part && <span className="companion-part">{direction.part} </span>}
                {sentence(direction.text)}
              </p>
            ) : (
              <p className="companion-sentence" key={direction.number}>
                {fromBoards.oneThingToTry} {direction.text}
              </p>
            ),
          )}
          {text("more") !== "" && <p className="companion-sentence">{text("more")}</p>}
          <div className="companion-actions">
            {backButton}
            {lookAgain}
            {short && (
              <button className="companion-secondary" type="button" onClick={() => setCardSize("full")}>
                {drafts.readItAll}
              </button>
            )}
            {/* Board: PracticeComplete. With nothing to change in this part, the next step is the next part. */}
            {shape === "complete" && nextPart && onNextPart && (
              <button
                className="companion-secondary"
                type="button"
                onClick={() => {
                  backToIt();
                  onNextPart();
                }}
              >
                {fromBoards.onTo(nextPart)}
              </button>
            )}
            {shape === "complete" && thatsItButton}
            {shape === "complete" && compare}
          </div>
        </section>
        {corner.near && (
          <section className="site-card" aria-label={`From ${PRODUCT_NAME}`}>
            <div className="site-card-from">From {PRODUCT_NAME}</div>
            <p>{fromBoards.ceilingNear}</p>
          </section>
        )}
      </>
    );
  }

  return (
    <>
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
      {corner.at === "idle" && placed.length > 0 && !cornerTaken && (
        <button className="button-quiet clear-notes" type="button" onClick={clearNotes}>
          {fromBoards.clearNotes}
        </button>
      )}
      <div ref={cornerRef} className="corner">
        {cornerContent()}
      </div>
      <p className="sr-only" role="status">
        {announcement}
      </p>
    </>
  );
}
