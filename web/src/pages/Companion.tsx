import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { aboutWorking, aboutYouOf, comparisonOf, directionsOf } from "worker/src/app/feedback-format";
import { api } from "../api";
import { liftClearOfCard, type ScreenBox } from "../canvas/notes";
import { PRODUCT_NAME } from "../config";
import { drafts as learnDrafts } from "../copy/learn";
import { changedFromBoards, drafts, fromBoards } from "../copy/practice";
import { startExploring } from "../learn";
import { readAnswer } from "../look";
import { type QuestionTopics, topicOfPart } from "../topics";
import { watchForPause } from "./check-in";
import "./Companion.css";
import { IssueNumber } from "./IssueNumber";
import type { LookSource } from "./look-source";
import { LeaveLink, useLeave } from "./ProfileAsk";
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
 * The companion's corner of the question page (docs/spec.md, "伴侣的角落",
 * "反馈", "等待"). What it looks at is handed to it (./look-source.ts): a page
 * written on screen (./InkLook.tsx) or photos of paper (./PhotoLook.tsx).
 * Each of those sends itself and draws the companion's notes its own way.
 *
 * Boards: Practice (the button), PracticeReading and PracticeReading2 (it is
 * reading), PracticeCheckin (it asks how it is going), PracticeFeedback,
 * PracticeOffTrack and PracticeComplete (what it
 * says), FeedbackNext and FeedbackFinish (only the numbers are left),
 * PracticeNotes (its notes folded away), ReadFail, TapEmpty,
 * CeilingNear and CeilingHit. "Stuck?" beside the button, and what its menu
 * opens, are drawn in ./Stuck.tsx; when each shows is decided here.
 *
 * Who speaks: the companion says what it sees in the working, in its own
 * card. That it could not finish, that today's looks are used up, and what
 * to do when someone may be in danger are said by the site, in a white card
 * marked "From [Name]" (docs/decisions.md, "谁在说话").
 *
 * Left out because their features are not built yet: Explore this concept,
 * Another way to see it, Didn't help, and the links on CeilingHit.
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
  /** The student has paused, and the companion asks how it is going (board: PracticeCheckin). No look is used. */
  | { at: "check-in" }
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
  | { at: "stuck-failed" }
  /** "Explore this concept" could not start: the day's explorations are used up, or the companion failed. */
  | { at: "explore-failed"; enough: boolean };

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

export interface CompanionProps {
  questionId: string;
  /** The working the companion looks at, and where its notes go. */
  working: LookSource;
  /** Today's looks were already used up when the page opened. */
  ceilingReached: boolean;
  /** Another card is using the bottom left corner. */
  cornerTaken: boolean;
  /**
   * Goes up when the page wants a look without "Show my working" being
   * pressed: photos of the working have just come in (docs/spec.md, "等待":
   * "在纸上作答时，从按下快门开始读").
   */
  lookNow?: number;
  /**
   * Set while the companion may still ask "How's it going?" on this
   * question: after how long a pause, and what to do once it has asked.
   */
  checkIn?: { pauseMs: number; onAsked: () => void };
  /** Goes up with every change to a page written on screen: a student who writes on has answered the question. */
  changes?: number;
  /** On paper, the check-in's third answer: opens the chooser for a photo ("Snap what I have"). */
  onSnap?: () => void;
  /** The part of the question the student is on, when it has parts: its line of the mark scheme is the one shown. */
  currentPart?: string;
  /** The topic of the syllabus each part is on (../topics.ts): where "Explore this concept" leads. */
  topics?: QuestionTopics;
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
  /**
   * Set while the try on the page is still to be started, on a clean page
   * (./QuestionPage.tsx): starts it, and resolves to whether it is started
   * now. Whatever here changes how the question stands waits for it.
   */
  begin?: () => Promise<boolean>;
  /**
   * On a new try: lays the try before it beside the working (board:
   * PracticeRedoFeedback, "See both tries"). Offered on the card in which the
   * companion sets the two tries side by side.
   */
  onSeeBoth?: () => void;
  /** Reading the whole mark scheme now would bring the question back to the desk in a few days. */
  comesBack: boolean;
  /**
   * The page was opened to read what the companion said about the working
   * while it was closed (./saved-look.ts): its card is open on that reply,
   * as it would be had the student just asked.
   */
  openOnLast?: boolean;
}

export function Companion({
  questionId,
  working,
  ceilingReached,
  cornerTaken,
  lookNow,
  checkIn,
  changes,
  onSnap,
  currentPart,
  topics,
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
  begin,
  onSeeBoth,
  comesBack,
  openOnLast,
}: CompanionProps) {
  /** The try on the page is started, or has just been. */
  const started = async () => !begin || (await begin());
  const navigate = useNavigate();
  /** The way out of the question: the companion may have something to ask first (./ProfileAsk.tsx). */
  const leave = useLeave();
  const [corner, setCorner] = useState<Corner>(() => {
    const last = openOnLast ? working.lastAnswer?.() : undefined;
    // The student has not read this reply yet: to them it is the first on the question.
    return last && readAnswer(last, true).shape !== null
      ? { at: "answer", answer: last, firstLook: true, near: false, ownReading: scheme === "without" }
      : { at: "idle" };
  });
  const [reached, setReached] = useState(ceilingReached);
  /** "I don't have one", in the frame that says there is no mark scheme: it is put away. */
  const [ownPutAway, setOwnPutAway] = useState(false);
  const cancel = useRef<AbortController | null>(null);
  /** "Show it" has been pressed and the try is being ended. */
  const [ending, setEnding] = useState(false);
  /** "Explore this concept" has been pressed and the companion is writing the first question. */
  const [exploring, setExploring] = useState(false);
  /**
   * How far into each part's marking points the student has been shown, by
   * the part's label. The card opens again on the line they left it at:
   * nothing more of the mark scheme shows without "Show the next line".
   */
  const seenLines = useRef(new Map<string, number>());
  /**
   * The feedback card's length. "auto" until the answer is whole; "short"
   * when moving the page alone cannot bring every note out from under the
   * full card (PROGRESS.md, C10); "full" once the student opens it again.
   */
  const [cardSize, setCardSize] = useState<"auto" | "short" | "full">("auto");

  // While the companion is reading or has just spoken, its notes are written
  // out on the working. Afterwards, on a page written on screen, each folds
  // into a "note" tag on its line.
  const unfolded = corner.at === "reading" || corner.at === "answer" || corner.at === "same";

  // What a screen reader hears. One region that is always on the page, so the
  // change is announced: "Reading…" while the companion reads, then the card's
  // words once the answer is whole, not word by word as it streams in.
  const cornerRef = useRef<HTMLDivElement>(null);
  const [announcement, setAnnouncement] = useState("");
  const lastState = useRef<Corner["at"] | undefined>(undefined);
  /** The corner has just changed without the student pressing anything in it: the focus stays where it is. */
  const byItself = useRef(false);
  useLayoutEffect(() => {
    const element = cornerRef.current;
    if (!element) return;
    if (corner.at === "idle") {
      setAnnouncement("");
    } else if (corner.at === "reading") {
      setAnnouncement(working.reading);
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
    const unasked = byItself.current;
    byItself.current = false;
    if (!changed || unasked) return;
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
  }, [corner.at, working.reading]);

  // The notes the corner has just drawn find their places on the working.
  useLayoutEffect(() => working.drawn?.());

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
    const paper = working.box();
    const card = cornerRef.current?.querySelector(".companion-card");
    if (!paper || !card) return;
    const cardRect = card.getBoundingClientRect();
    const cardBox: ScreenBox = [cardRect.left, cardRect.top, cardRect.right, cardRect.bottom];
    const { lift, clear } = liftClearOfCard(working.noteBoxes(), cardBox, paper);
    // First try the card as it is. If the notes cannot all come out from
    // under it, make it short and try again (this effect runs once more).
    if (!clear && cardSize === "auto") {
      setCardSize("short");
      return;
    }
    if (lift < 0) working.lift(lift);
  }, [corner.at, cardSize]);

  async function show() {
    if (working.isEmpty()) {
      setCorner({ at: "empty" });
      return;
    }
    if (reached) {
      setCorner({ at: "ceiling" });
      return;
    }
    if (!(await started())) {
      setCorner({ at: "failed" });
      return;
    }
    const firstLook = !working.looked();
    // As it stands now, when the working goes out: the backend sends the mark scheme along when it has it.
    const ownReading = scheme === "without";

    const begun = await working.begin();
    if (begun === "empty") {
      setCorner({ at: "empty" });
      return;
    }
    if ("same" in begun) {
      setCorner({ at: "same", answer: begun.same });
      return;
    }
    const controller = new AbortController();
    cancel.current = controller;
    setCorner({ at: "reading", answer: "" });

    let latest = "";
    const result = await begun.send(controller.signal, (answer) => {
      latest = answer;
      setCorner({ at: "reading", answer });
    });
    cancel.current = null;

    const answered = result.kind === "done" && readAnswer(latest, true).shape !== null;
    // An answer the page shows leaves its notes on the working; anything else puts back what was there.
    begun.end(answered ? latest : null);
    if (result.kind === "done" && answered) {
      const near = result.near && !nearSaidToday();
      if (near) rememberNearSaid();
      if (result.reached) setReached(true);
      setCorner({ at: "answer", answer: latest, firstLook, near, ownReading });
    } else if (result.kind === "ceiling") {
      setReached(true);
      setCorner({ at: "ceiling" });
    } else if (result.kind === "cancelled") {
      setCorner({ at: "idle" });
    } else {
      // The companion could not finish, or what came back was not an answer it is allowed to give.
      setCorner({ at: "failed" });
    }
  }

  // The page asked for a look: the photos of the working have just come in.
  const askedFor = useRef(lookNow);
  // biome-ignore lint/correctness/useExhaustiveDependencies: only a change of `lookNow` asks; `show` is new on every render
  useEffect(() => {
    if (askedFor.current === lookNow) return;
    askedFor.current = lookNow;
    void show();
  }, [lookNow]);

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

  // "How's it going?" (docs/spec.md, "伴侣的角落"): asked when the student has
  // paused, only while the corner has nothing else in it.
  const idle = corner.at === "idle";
  const pauseMs = checkIn?.pauseMs;
  const onAsked = useRef(checkIn?.onAsked);
  onAsked.current = checkIn?.onAsked;
  useEffect(() => {
    if (!idle || pauseMs === undefined) return;
    return watchForPause(pauseMs, () => {
      byItself.current = true;
      setCorner({ at: "check-in" });
      onAsked.current?.();
    });
  }, [idle, pauseMs]);

  // The question goes by itself once the student writes on ("学生继续写就自动消失").
  // Typing changes the page only when the line is finished, so its keys are heard too.
  const asking = corner.at === "check-in";
  const changesWhenAsked = useRef(changes);
  if (!asking) changesWhenAsked.current = changes;
  useEffect(() => {
    if (!asking) return;
    const goAway = () => {
      byItself.current = true;
      setCorner({ at: "idle" });
    };
    if (changes !== changesWhenAsked.current) goAway();
    window.addEventListener("input", goAway);
    return () => window.removeEventListener("input", goAway);
  }, [asking, changes]);

  // The student wrote on a question they had just skipped: it is not skipped any more, and the card that said so goes.
  useEffect(() => {
    if (!skipped) setCorner((now) => (now.at === "skipped" ? { at: "idle" } : now));
  }, [skipped]);

  /** "Skip for now": the question stays as it is and is marked as skipped (docs/spec.md, "卡住了"). */
  async function skip() {
    setCorner((await started()) && (await onSkip(true)) ? { at: "skipped" } : { at: "stuck-failed" });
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
      if (!(await started())) throw new Error("the try could not be started");
      const response = await api.questions[":id"].end.$post({
        param: { id: questionId },
        json: { part: currentPart },
      });
      if (!response.ok) throw new Error("the try could not be ended");
      navigate(`/questions/${questionId}/mark-scheme`);
    } catch {
      setEnding(false);
      setCorner({ at: "stuck-failed" });
    }
  }

  /**
   * Boards: PracticeFeedback, PaperFeedback, "Explore this concept". Beside
   * a direction, a way to the idea behind the part: an exploration of the
   * topic that part is on (docs/milestones.md, step eleven). The question
   * stays on the desk as it is, with what there is to look at; the topic's
   * page lists it, which is the way back.
   */
  const exploreTopic = topicOfPart(topics ?? {}, currentPart);
  async function explore() {
    if (!exploreTopic || exploring) return;
    setExploring(true);
    const begun = await startExploring(exploreTopic);
    setExploring(false);
    if (begun.is === "started") leave(`/learn/explore/${begun.exploration.id}`);
    else setCorner({ at: "explore-failed", enough: begun.is === "enough" });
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
    leave("/desk");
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

  const backButton = (
    <button className="companion-primary" type="button" onClick={backToIt}>
      {fromBoards.backToIt}
    </button>
  );

  /** On a card that is still open after the working changed: look at the page as it is now. */
  const lookAgain = working.changedSinceLook && !reached && (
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

  /** Board: PracticeCheckin. */
  const checkInCard = (
    <div className="empty-bubble-row">
      <div className="empty-bubble">
        <p className="check-in-question">{fromBoards.checkIn.question}</p>
        <div className="companion-actions">
          <button className="empty-bubble-answer" type="button" onClick={backToIt}>
            {fromBoards.checkIn.fine}
          </button>
          <button className="empty-bubble-answer" type="button" onClick={() => setCorner({ at: "stuck" })}>
            {fromBoards.checkIn.aBitStuck}
          </button>
          <button
            className="empty-bubble-answer"
            type="button"
            onClick={() => {
              if (!onSnap) return void show();
              backToIt();
              onSnap();
            }}
          >
            {onSnap ? fromBoards.checkIn.snap : fromBoards.checkIn.haveALook}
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
      return (
        <EndAttempt busy={ending} comesBack={comesBack} onShow={() => void showWhole()} onKeep={backToIt} />
      );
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
    if (corner.at === "explore-failed") {
      return siteCard(null, [corner.enough ? learnDrafts.enoughToday : learnDrafts.startFailed], siteBack);
    }

    if (corner.at === "reading") {
      const first = readAnswer(corner.answer, false).lines.find(
        (line) => line.tag !== "note" && line.tag !== "desk" && line.tag !== "safety" && line.tag !== "empty",
      );
      // Board PracticeReading: nothing has arrived yet, and the student can still cancel.
      if (!first) {
        return (
          <div className="reading-pill">
            <span className="corner-dot" aria-hidden="true" />
            {working.reading}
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
    if (corner.at === "check-in") return checkInCard;

    if (corner.at === "same") {
      // Board: SamePage. The direction is what the student was left with; a
      // reply without one is quoted whole.
      const { lines: last, shape: lastShape } = readAnswer(corner.answer, true);
      const directions = directionsOf(last);
      const whole = last.find(
        (line) => line.tag !== "note" && line.tag !== "desk" && line.tag !== "last_time",
      );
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
    const ownReading = corner.firstLook && corner.ownReading && aboutWorking(shape);
    // Boards: FeedbackNext and FeedbackFinish. The method is whole and only
    // the numbers are left: the companion lets the student go on, or asks
    // for the number. Each card has two answers and nothing else, one that
    // goes back to the page to work it out and one that goes on: to the next
    // part, or, on the last part, out of the question as "That's it for
    // now" does (docs/decisions.md, 2026-12-20).
    const numbersLeft = shape === "next" || shape === "finish";
    const onward = nextPart && onNextPart;
    const goOn = () => {
      if (onward) {
        backToIt();
        onward();
      } else {
        void thatsIt();
      }
    };
    const directions = directionsOf(lines);
    // Board: PracticeRedoFeedback. On a new try, what the companion says of the try before it comes first, beside its dot.
    const compared = comparisonOf(lines);
    // Board: PracticeRedoFeedback. What this try says about something the companion has noticed in the student.
    const aboutYou = aboutYouOf(lines);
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
            <p>{compared ?? said}</p>
          </div>
          {compared && <p className="companion-sentence">{said}</p>}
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
          {aboutYou && (
            <p className="companion-about-you">
              {aboutYou} <LeaveLink to="/you">{fromBoards.again.whatIKnow}</LeaveLink>
            </p>
          )}
          <div className="companion-actions">
            {!numbersLeft && backButton}
            {shape === "direction" && exploreTopic && (
              <button
                className="companion-secondary"
                type="button"
                aria-busy={exploring}
                onClick={() => void explore()}
              >
                {exploring && <span aria-hidden="true" className="corner-dot companion-exploring" />}
                {fromBoards.exploreConcept}
              </button>
            )}
            {shape === "next" && (
              <>
                <button className="companion-primary" type="button" onClick={goOn}>
                  {onward ? fromBoards.onTo(nextPart) : fromBoards.thatsItForNow}
                </button>
                <button className="companion-link" type="button" onClick={backToIt}>
                  {fromBoards.numbersLeft.finishAnyway}
                </button>
              </>
            )}
            {shape === "finish" && (
              <>
                <button className="companion-primary" type="button" onClick={backToIt}>
                  {fromBoards.numbersLeft.finishIt}
                </button>
                <button className="companion-link" type="button" onClick={goOn}>
                  {fromBoards.numbersLeft.notThisTime}
                </button>
              </>
            )}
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
            {compared && onSeeBoth && (
              <button className="companion-secondary" type="button" onClick={onSeeBoth}>
                {fromBoards.again.seeBoth}
              </button>
            )}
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
      {working.notes(unfolded)}
      {corner.at === "idle" && working.clearNotes && !cornerTaken && (
        <button className="button-quiet clear-notes" type="button" onClick={working.clearNotes}>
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
