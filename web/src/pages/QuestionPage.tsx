import { type RefObject, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, Navigate, useNavigate, useParams, useSearchParams } from "react-router";
import type { InkViewport } from "../../../core/pkg/ink_core.js";
import { api } from "../api";
import { type SchemeView, useBringScheme } from "../bring/scheme";
import type { WorkingView } from "../bring/working";
import { InkSurface, type SurfaceMark, type Tool } from "../canvas/InkSurface";
import { linesOf } from "../canvas/page-image";
import {
  deleteSelection as deleteSelected,
  isEmptySelection,
  measured,
  NOTHING_SELECTED,
  type Selection,
  undo as undoStep,
} from "../canvas/typed";
import { type OpenInkPage, useInkPage } from "../canvas/useInkPage";
import { SiteNote } from "../components/SiteNote";
import { Toolbar } from "../components/Toolbar";
import { CHECK_IN } from "../config";
import { fromBoards as deskCopy, drafts as deskDrafts } from "../copy/desk";
import { fromBoards as paperCopy, drafts as paperDrafts } from "../copy/paper";
import { drafts, firstMilestone, fromBoards } from "../copy/practice";
import type { EarlierForLook } from "../look";
import { usePageTitle } from "../page-title";
import type { QuestionTopics } from "../topics";
import { dayOf, momentOf } from "../when";
import { Companion } from "./Companion";
import { recentErasings } from "./check-in";
import { useInkLook } from "./InkLook";
import { PhotoWorking } from "./PhotoWorking";
import { LeaveAsking, LeaveLink } from "./ProfileAsk";
import { type PutAwayTry, TryShown, tryName, useTryPicture } from "./PutAwayTry";
import { type Part, QuestionParts } from "./QuestionParts";
import { SchemeLine, SchemeSaid } from "./SchemeLine";
import type { SchemeReady } from "./Stuck";
import { useSkip } from "./skip";
import "./QuestionPage.css";
import "./WholePaper.css";

/** The space above the first thing in the question's column (QuestionPage.css, `.question-aside`). */
const COLUMN_PADDING = 24;
/** The dots on the paper are this far apart at zoom 1 (docs/design.md). */
const DOT_GRID = 24;
const HINT_SEEN = "tools-hint-seen";
/** Kept in this browser: the pen card has been answered, and "Type only" is on. */
const PEN_SEEN = "pen-spotted-seen";
const TYPE_ONLY = "type-only";

/** While a question's parts are being read, the page asks again this often, and this many times. */
const ASK_PARTS_EVERY_MS = 1500;
const ASK_PARTS_TIMES = 20;

/**
 * Where the parts' labels go on the paper, in page units. The first part's
 * label sits above where writing starts; a part started later goes this far
 * under the lowest thing on the page, and at least this far under the mark
 * before it.
 */
export const FIRST_MARK_Y = 22;
const MARK_GAP = 56;
const MARK_APART = 120;
/** A mark brought into view is put this far from the top of the paper, in screen pixels. */
const MARK_FROM_TOP = 96;

/** Whether this browser remembers a choice. Without storage, nothing is remembered. */
function remembered(key: string): boolean {
  try {
    return localStorage.getItem(key) !== null;
  } catch {
    return false;
  }
}

function remember(key: string, on: boolean) {
  try {
    if (on) localStorage.setItem(key, "1");
    else localStorage.removeItem(key);
  } catch {
    // Without storage the choice lasts until the page is closed.
  }
}

/** Board: PracticeReturn, "Left here on Tuesday." */
function leftHere(time: number): string {
  const day = dayOf(time);
  return day === null ? drafts.leftHereToday : fromBoards.leftHere(day);
}

/**
 * Boards: Practice, UploadOpen, ToolsHint and PenSpotted. The way back to
 * the desk, the student's own photo of the question on the left, and the
 * scratch paper with its tools on the right. The companion's corner of the
 * paper is in Companion.tsx.
 *
 * The header has the switch between working on screen and on paper (board:
 * Paper), which the question remembers. On paper, the right side holds the
 * photos of the student's working instead of the scratch paper
 * (./PhotoWorking.tsx); what was written on screen is kept and comes back
 * with the switch.
 *
 * Under the photo is the strip that lists what was brought (board:
 * Practice): the question, and its mark scheme once there is one. The board
 * draws the strip as a link to the page that sorts a pile of pages, which is
 * not built; until it is, the strip is where a mark scheme is brought from
 * and where the student sees how that stands (./SchemeLine.tsx).
 *
 * Then come the question's parts, once they have been read
 * (./QuestionParts.tsx). They stay at the foot of the question's column
 * while the photo scrolls, since a question cut from a paper is often
 * taller than the screen.
 *
 * A question whose try has ended with the whole mark scheme is not worked
 * on here any more: it shows its working beside the mark scheme
 * (./MarkSchemePage.tsx).
 *
 * A question can be tried again (docs/spec.md, "我的题"; boards: EarlierOpen,
 * PracticeRedo, PracticeRedoPeek, PracticeReturn). A try that is done is
 * shown, not written on, with "Try it again on a clean page". That leads to
 * this page with `?again`: a clean page for the next try, which is started
 * when the student first writes on it, brings a photo for it or asks the
 * companion or the Stuck menu for something, and not before. The try before
 * the one on the page is put away under the question, one press from being
 * shown there, beside the paper (./PutAwayTry.tsx). The board lays it over
 * the top right of the paper; it is in the question's column so that
 * nothing the student is writing is covered (docs/decisions.md, 2026-12-18).
 *
 * Left out because their features are not built yet: the formula sheet,
 * "About this kind of question" and the "=" tool.
 */
export function QuestionPage() {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  /** The address asks for a clean page: "Try it again on a clean page", or a question that is back on the desk. */
  const [search] = useSearchParams();
  const wantsAgain = search.has("again");
  /** The address asks for what the companion said while the question was closed: a question opened from a paper's review. */
  const wantsSaid = search.has("said");
  /**
   * The question's paper is being worked straight through (board:
   * WholeScreen): the paper's questions are in the header, and the companion
   * keeps quiet until "I'm done".
   */
  const [sitting, setSitting] = useState<Sitting | null>(null);
  const [state, setState] = useState<"loading" | "found" | "missing" | "failed">("loading");
  /** Goes up on "Try again", to ask for the question once more. */
  const [attempt, setAttempt] = useState(0);
  /** Today's looks were already used up when the page opened. */
  const [ceilingReached, setCeilingReached] = useState(false);
  /** When the question was brought: the page is named by it, as its row on the desk is. */
  const [createdAt, setCreatedAt] = useState<number>();
  usePageTitle(createdAt === undefined ? undefined : deskDrafts.rowLabel(momentOf(createdAt)));
  /** The question's parts, or null while none have been read. */
  const [parts, setParts] = useState<Part[] | null>(null);
  /** The topic of the syllabus each part is on (../topics.ts). */
  const [topics, setTopics] = useState<QuestionTopics>({});
  /** How the reading of the parts stands (worker/migrations/0007_question_parts.sql). */
  const [read, setRead] = useState<string>();
  /** The part the student is on, as the page of working has it. It is the first until they pick another. */
  const [currentPart, setCurrentPart] = useState<string>();
  /** The parts with something written under them, as the paper reports them. */
  const [startedParts, setStartedParts] = useState<readonly string[]>([]);
  /** The question's short name, once it has been read. */
  const [title, setTitle] = useState<string | null>(null);
  /** The paper puts its way of going to a part here, for the row under the photo. */
  const goToPart = useRef<((label: string) => void) | null>(null);
  /** How the question's mark scheme stands, or null when it has none. */
  const [scheme, setScheme] = useState<SchemeView | null>(null);
  /** The paper the question was cut from, and whether the student has said they have no mark scheme for it. */
  const [paper, setPaper] = useState<{ id: string; noScheme: boolean } | null>(null);
  /** The question's marking has been found on the pages of a mark scheme: those pages can be shown. */
  const [schemeFound, setSchemeFound] = useState(false);
  /** When the question was skipped, as it stood when the page opened. */
  const [skippedAt, setSkippedAt] = useState<number | null>(null);
  /**
   * The try on the page: which of the question's tries it is, and whether it
   * is still to be started, which is so on a clean page nothing has been
   * done on yet.
   */
  const [tryOnPage, setTryOnPage] = useState({ number: 1, pending: false });
  /** How the try on the page ended, when it has. */
  const [done, setDone] = useState<{ at: number; by: string } | null>(null);
  /** The try before the one on the page, which is put away. */
  const [earlier, setEarlier] = useState<PutAwayTry | null>(null);
  /** The student has asked to see it ("Show"). */
  const [peeking, setPeeking] = useState(false);
  // Shown, it comes into view: under a tall question it is below what the column
  // shows. Its picture is drawn a moment after the card itself, so the column
  // follows the card while it grows to its height, and then lets go.
  const peek = useRef<HTMLElement>(null);
  useEffect(() => {
    const card = peek.current;
    if (!peeking || !card) return;
    // Only the question's column moves: asking the card itself to come into view would move the whole page too.
    const bring = () => {
      const column = aside.current;
      if (!column) return;
      const down = card.getBoundingClientRect().top - column.getBoundingClientRect().top;
      column.scrollTo({ top: column.scrollTop + down - COLUMN_PADDING, behavior: "smooth" });
    };
    bring();
    const observer = new ResizeObserver(bring);
    observer.observe(card);
    const settled = window.setTimeout(() => observer.disconnect(), 800);
    return () => {
      window.clearTimeout(settled);
      observer.disconnect();
    };
  }, [peeking]);
  /** Reading the whole mark scheme on this try would bring the question back to the desk in a few days. */
  const [wouldComeBack, setWouldComeBack] = useState(false);
  /** The companion may still ask "How's it going?" on this question (./check-in.ts). */
  const [checkIn, setCheckIn] = useState(false);
  /** It has asked: not again on this question, on any device. */
  const checkedIn = useCallback(() => {
    setCheckIn(false);
    // If it did not reach the backend, the question may be asked once more another day.
    api.questions[":id"]["checked-in"].$post({ param: { id } }).catch(() => undefined);
  }, [id]);
  /** "On paper" or "On screen" as chosen on a clean page, to be kept with the try once it is started. */
  const chosenMode = useRef<boolean | null>(null);
  /** Whether the student is working on this question on paper. */
  const [onPaper, setOnPaper] = useState(false);
  /**
   * The photos of the working and what the companion said of them. Kept here
   * as the page with the photos changes them, so that they are still there
   * when the student switches to the screen and back.
   */
  const [working, setWorking] = useState<WorkingView>({ pages: [], look: null });

  /** "On paper" or "On screen": shown at once, and kept with the question. */
  function workOn(paper: boolean) {
    if (paper === onPaper) return;
    setOnPaper(paper);
    // Before the try on a clean page is started, the question's row still tells of the try before it.
    if (tryOnPage.pending) {
      chosenMode.current = paper;
      return;
    }
    // If it did not reach the backend the page still works; the question opens the old way next time.
    api.questions[":id"]["on-paper"].$put({ param: { id }, json: { onPaper: paper } }).catch(() => undefined);
  }

  /** Asks again for what is read in the background: the parts, and the mark scheme. */
  const refresh = useCallback(async () => {
    try {
      const response = await api.questions[":id"].$get({ param: { id } });
      if (!response.ok) return;
      const question = await response.json();
      setParts(question.parts);
      setTopics(question.topics);
      setRead(question.read);
      setTitle(question.title);
      setScheme(question.scheme);
      setSchemeFound(question.schemeFound);
      setPaper(question.paper);
    } catch {
      // The next ask may get through; the question works without them meanwhile.
    }
  }, [id]);
  const bring = useBringScheme({ questionId: id }, scheme, refresh);

  /** "I don't have one for this paper": kept with the paper, so its other questions know too. */
  async function sayNoScheme(paperId: string) {
    // Taken at their word at once; if it did not reach the backend, the next question says the sentence again.
    setPaper({ id: paperId, noScheme: true });
    try {
      await api.papers[":id"]["no-scheme"].$post({ param: { id: paperId } });
    } catch {
      // Nothing to tell the student: they asked for one sentence less.
    }
  }

  // When the strip has something new to tell the student after they brought a
  // mark scheme, the question's column goes to its foot, where the strip is:
  // on a tall question it is below what shows, and what floats over the
  // column's foot would lie over the news.
  const aside = useRef<HTMLElement>(null);
  const stripSays = `${bring.phase.is}:${bring.note ?? ""}`;
  const stripSaid = useRef(stripSays);
  useEffect(() => {
    const before = stripSaid.current;
    stripSaid.current = stripSays;
    if (before === stripSays) return;
    const wasBusy = before.startsWith("sending") || before.startsWith("reading");
    const news = stripSays.startsWith("none") || stripSays.startsWith("unread");
    if (!stripSays.endsWith(":") || (wasBusy && news)) {
      aside.current?.scrollTo({ top: aside.current.scrollHeight });
    }
  }, [stripSays]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: `attempt` is how "Try again" asks for the question once more
  useEffect(() => {
    let current = true;
    api.questions[":id"]
      .$get({ param: { id } })
      .then(async (response) => {
        if (!current) return;
        // Only "not found" means the question is gone. Anything else (no
        // connection, a server error) says nothing about the question, so the
        // page says it could not open it instead of leaving for the desk.
        if (response.status === 404) return setState("missing");
        if (!response.ok) return setState("failed");
        const question = await response.json();
        if (!current) return;
        setCeilingReached(question.ceilingReached);
        setCreatedAt(question.createdAt);
        setParts(question.parts);
        setTopics(question.topics);
        setRead(question.read);
        setTitle(question.title);
        setScheme(question.scheme);
        setSchemeFound(question.schemeFound);
        setPaper(question.paper);
        setSitting(question.sitting);
        setCheckIn(question.checkIn);
        // Where "Leave, keep my place" brings the student back to.
        if (question.sitting && question.paper) {
          api.papers[":id"].place
            .$post({ param: { id: question.paper.id }, json: { place: question.sitting.place } })
            .catch(() => undefined);
        }
        // A paper worked straight through is worked on screen (docs/milestones.md, step nine).
        setOnPaper(question.sitting ? false : question.onPaper);
        // On a clean page after a try that ended with the mark scheme, the question has come back already.
        setWouldComeBack(question.wouldComeBack && question.done?.by !== "mark_scheme");
        // A clean page is for a try after one that has something in it: a
        // try that is done, or one the student wrote on or photographed for.
        let clean = wantsAgain;
        if (clean && !question.done && question.working.pages.length === 0) {
          const written = await fetch(`/api/questions/${id}/page?try=${question.try}`).catch(() => null);
          if (!current) return;
          clean = written?.status === 200;
          await written?.body?.cancel();
        }
        if (clean) {
          setTryOnPage({ number: question.try + 1, pending: true });
          setDone(null);
          setSkippedAt(null);
          setWorking(NO_WORKING);
          setEarlier({
            questionId: id,
            number: question.try,
            endedAt: question.done?.at ?? question.skippedAt ?? Date.now(),
            onPaper: question.onPaper,
            pages: question.working.pages,
            answer: question.working.look?.current ? question.working.look.answer : null,
          });
        } else {
          setTryOnPage({ number: question.try, pending: false });
          setDone(question.done);
          setSkippedAt(question.skippedAt);
          setWorking(question.working);
          setEarlier(question.earlier ? { questionId: id, ...question.earlier } : null);
          // The address asked for a clean page and there is nothing to put away.
          if (wantsAgain) navigate(`/questions/${id}`, { replace: true });
        }
        setState("found");
      })
      .catch(() => current && setState("failed"));
    return () => {
      current = false;
    };
  }, [id, attempt, wantsAgain]);

  // Starts the try on a clean page (worker/src/app/questions.ts, POST
  // /:id/tries): asked once, by whatever the student does first. Once it has
  // started, the address stops asking for a clean page, and the page asks the
  // backend how the question stands now.
  const beginning = useRef<{ of: string; asked: Promise<boolean> } | null>(null);
  const begin = useCallback((): Promise<boolean> => {
    const of = `${id}:${tryOnPage.number}`;
    if (beginning.current?.of === of) return beginning.current.asked;
    const asked = (async () => {
      try {
        const after = tryOnPage.number - 1;
        const response = await api.questions[":id"].tries.$post({ param: { id }, json: { after } });
        if (!response.ok) return false;
        const started = (await response.json()).try === after + 1;
        if (started && chosenMode.current !== null) {
          const onPaper = chosenMode.current;
          await api.questions[":id"]["on-paper"]
            .$put({ param: { id }, json: { onPaper } })
            .catch(() => undefined);
        }
        navigate(`/questions/${id}`, { replace: true });
        return started;
      } catch {
        return false;
      }
    })();
    beginning.current = { of, asked };
    // One that did not go through is asked again by the next thing the student does.
    void asked.then((started) => {
      if (!started && beginning.current?.asked === asked) beginning.current = null;
    });
    return asked;
  }, [id, tryOnPage.number, navigate]);

  // The earlier try's page, drawn once: for the card that shows it, and for the companion.
  const partLabels = useMemo(() => (parts ?? []).map((part) => part.label), [parts]);
  const earlierPicture = useTryPicture(state === "found" ? earlier : null, partLabels);

  // A question that was just brought is read in the background: ask again until its parts are in.
  const reading = state === "found" && (read === "waiting" || read === "reading");
  useEffect(() => {
    if (!reading) return;
    let asked = 0;
    const timer = window.setInterval(() => {
      asked += 1;
      if (asked >= ASK_PARTS_TIMES) window.clearInterval(timer);
      void refresh();
    }, ASK_PARTS_EVERY_MS);
    return () => window.clearInterval(timer);
  }, [reading, refresh]);

  // Deleted, someone else's, or never existed: back to the desk.
  if (state === "missing") return <Navigate to="/desk" replace />;
  if (state === "found" && done?.by === "mark_scheme") {
    return <Navigate to={`/questions/${id}/mark-scheme`} replace />;
  }
  /** The try on the page is done: it is shown, and the next thing to do with the question is another try. */
  const finished = state === "found" && done !== null;

  /** "Flag to come back", and taking the flag off: shown at once, and kept with the question. */
  function flag(flagged: boolean) {
    setSitting(
      (now) =>
        now && {
          ...now,
          flagged,
          questions: now.questions.map((each) => (each.id === id ? { ...each, flagged } : each)),
        },
    );
    api.questions[":id"].flag.$put({ param: { id }, json: { flagged } }).catch(() => undefined);
  }

  /** "I'm done": the quiet is over, and the companion looks at the paper (./PaperReview.tsx). */
  async function imDone() {
    if (!paper) return;
    try {
      const response = await api.papers[":id"].done.$post({ param: { id: paper.id } });
      if (response.ok) navigate(`/papers/${paper.id}/review`);
    } catch {
      // Not through: the button is still there to be pressed again.
    }
  }
  const cleanPagePath = `/questions/${id}?again`;

  // What the Stuck menu can show of the mark scheme (./Stuck.tsx). Its lines
  // need the marking points to have been read. Its pages only need the
  // question's marking to have been found on them, so "See the full mark
  // scheme" is ready earlier, and stays ready when the points could not be read.
  const { is } = bring.phase;
  const schemeLines: SchemeReady =
    is === "read"
      ? "ready"
      : is === "sending" || is === "reading"
        ? "reading"
        : is === "unread"
          ? "unread"
          : "none";
  const schemeWhole: SchemeReady = schemeFound && is !== "sending" && is !== "absent" ? "ready" : schemeLines;

  return (
    <LeaveAsking>
      <div className="question-page">
        <header className="question-header">
          <LeaveLink className="question-back" to="/desk">
            {sitting ? paperCopy.screen.leave : deskCopy.question.back}
          </LeaveLink>
          {state === "found" && sitting && (
            <>
              <nav className="sitting-questions" aria-label={paperCopy.screen.questions}>
                {sitting.questions.map((each) => {
                  const number = each.number || paperDrafts.place(each.place);
                  if (each.id === id) {
                    return (
                      <span className="sitting-question" aria-current="true" key={each.id}>
                        {number}
                      </span>
                    );
                  }
                  return (
                    <Link
                      className={each.flagged ? "sitting-question sitting-flagged" : "sitting-question"}
                      to={`/questions/${each.id}`}
                      aria-label={
                        each.flagged
                          ? paperCopy.screen.flagged(number)
                          : each.written
                            ? paperCopy.screen.hasWorking(number)
                            : paperDrafts.question(number)
                      }
                      key={each.id}
                    >
                      {number}
                      {each.written && <span className="sitting-written" aria-hidden="true" />}
                    </Link>
                  );
                })}
              </nav>
              <button
                className="sitting-flag"
                type="button"
                aria-pressed={sitting.flagged}
                onClick={() => flag(!sitting.flagged)}
              >
                {paperCopy.screen.flag}
              </button>
            </>
          )}
          {state === "found" && !finished && !sitting && (
            // biome-ignore lint/a11y/useSemanticElements: two buttons that are pressed or not; a fieldset would need a visible legend
            <div className="working-on" role="group" aria-label={drafts.workingOnLabel}>
              <button type="button" aria-pressed={onPaper} onClick={() => workOn(true)}>
                {fromBoards.onPaper.paper}
              </button>
              <button type="button" aria-pressed={!onPaper} onClick={() => workOn(false)}>
                {fromBoards.onPaper.screen}
              </button>
            </div>
          )}
        </header>
        {state === "failed" && (
          <main className="question-failed">
            <SiteNote
              action={
                <button
                  className="button-quiet"
                  type="button"
                  onClick={() => {
                    setState("loading");
                    setAttempt((value) => value + 1);
                  }}
                >
                  {deskDrafts.tryAgain}
                </button>
              }
            >
              {deskDrafts.questionFailed}
            </SiteNote>
          </main>
        )}
        {state !== "failed" && (
          <div className="question-body">
            {/* It scrolls by itself, so it can be reached and scrolled from the keyboard. */}
            {/* biome-ignore lint/a11y/noNoninteractiveTabindex: a scrolling region has to take the focus to be scrolled with the keys */}
            <aside className="question-aside" tabIndex={0} ref={aside}>
              <div className="question-card">
                {state === "found" && (
                  <img
                    className="question-photo"
                    src={`/api/questions/${id}/image`}
                    alt={deskCopy.question.photoLabel}
                  />
                )}
              </div>
              {/* Board: PracticeRedo. The try before this one is put away, one press from being shown. */}
              {state === "found" && !finished && earlier && !peeking && (
                <div className="try-hidden">
                  <span>{fromBoards.again.hidden(tryName(earlier.endedAt))}</span>
                  <button className="try-toggle" type="button" onClick={() => setPeeking(true)}>
                    {fromBoards.again.show}
                  </button>
                </div>
              )}
              {/* Board: PracticeRedoPeek. Shown, it takes the place of the line that said it was hidden. */}
              {state === "found" && !finished && earlier && peeking && (
                <section className="try-peek" aria-label={tryName(earlier.endedAt)} ref={peek}>
                  <div className="try-peek-head">
                    <h2 className="try-peek-title">{tryName(earlier.endedAt)}</h2>
                    <button className="try-toggle" type="button" onClick={() => setPeeking(false)}>
                      {fromBoards.again.hide}
                    </button>
                  </div>
                  <TryShown shown={earlier} picture={earlierPicture} layout="card" />
                </section>
              )}
              {state === "found" && !sitting && (
                <div className="question-brought">
                  <span className="question-brought-title">{fromBoards.brought.title}</span>
                  <span className="brought-chip">{fromBoards.brought.question}</span>
                  <SchemeLine bring={bring} />
                  <SchemeSaid bring={bring} notFound={drafts.schemeNotFound} />
                  {bring.picker}
                </div>
              )}
              {state === "found" && parts && (
                <QuestionParts
                  // Keyed by how the reading stands, so the card starts from the parts as they were read.
                  key={`${id}:${read}`}
                  questionId={id}
                  parts={parts}
                  unsure={read === "unsure"}
                  current={currentPart ?? parts[0]?.label}
                  onCurrent={(label) => goToPart.current?.(label)}
                  title={title}
                  started={startedParts}
                  // The card offers the mark scheme too, while the question has none.
                  onAddScheme={
                    bring.phase.is === "absent" && !bring.busy && !paper?.noScheme && !sitting
                      ? bring.add
                      : undefined
                  }
                  onChecked={(checked) => {
                    setParts(checked);
                    setRead("read");
                  }}
                />
              )}
            </aside>
            {finished && done && (
              <FinishedTry
                key={`${id}:${tryOnPage.number}`}
                shown={{
                  questionId: id,
                  number: tryOnPage.number,
                  endedAt: done.at,
                  onPaper,
                  pages: working.pages,
                  answer: working.look?.current ? working.look.answer : null,
                }}
                parts={partLabels}
                againPath={cleanPagePath}
              />
            )}
            {/* Keyed by question and try, so each opens with its own ink and tools, or its own photos. */}
            {state === "found" &&
              !finished &&
              (() => {
                const shared: PaperProps = {
                  questionId: id,
                  ceilingReached,
                  parts: parts ?? NO_PARTS,
                  topics,
                  onCurrentPart: setCurrentPart,
                  onStartedParts: setStartedParts,
                  goToPart,
                  scheme:
                    bring.phase.is === "read"
                      ? "with"
                      : bring.phase.is !== "absent" && bring.phase.is !== "none"
                        ? "coming"
                        : paper?.noScheme
                          ? "said-none"
                          : "without",
                  onAddScheme: bring.busy ? undefined : bring.add,
                  onNoSchemeForPaper: paper && !paper.noScheme ? () => void sayNoScheme(paper.id) : undefined,
                  schemeLines,
                  schemeWhole,
                  skippedAt,
                  deskPath: paper ? `/papers/${paper.id}` : "/desk",
                  tryNumber: tryOnPage.number,
                  comesBack: wouldComeBack,
                  begin: tryOnPage.pending ? begin : undefined,
                  cleanPagePath,
                  earlierForLook:
                    earlier && !earlier.onPaper && typeof earlierPicture === "object"
                      ? { page: earlierPicture.blob, said: earlierPicture.said }
                      : undefined,
                  // With the earlier try already shown beside the working, there is nothing more to open.
                  onSeeBoth: earlier && !peeking ? () => setPeeking(true) : undefined,
                  onDone: sitting ? () => void imDone() : undefined,
                  openOnLast: wantsSaid,
                  onCheckedIn: checkIn ? checkedIn : undefined,
                };
                const key = `${id}:${tryOnPage.number}`;
                return onPaper ? (
                  <PhotoWorking key={`${key}:paper`} {...shared} working={working} onWorking={setWorking} />
                ) : (
                  <Paper key={key} {...shared} />
                );
              })()}
          </div>
        )}
      </div>
    </LeaveAsking>
  );
}

const NO_PARTS: Part[] = [];
const NO_WORKING: WorkingView = { pages: [], look: null };

/**
 * Board: EarlierOpen. A try that is done, in the paper's place: the working
 * and the companion's notes as they were left, and the way to a clean page.
 */
function FinishedTry({
  shown,
  parts,
  againPath,
}: {
  shown: PutAwayTry;
  parts: readonly string[];
  againPath: string;
}) {
  const picture = useTryPicture(shown, parts);
  const name = tryName(shown.endedAt);
  return (
    <section
      className={shown.onPaper ? "question-paper photo-working" : "paper question-paper"}
      aria-label={name}
    >
      <div className={shown.onPaper ? "try-open try-open-photos" : "try-open"}>
        <p className="try-label">{fromBoards.again.cantBeChanged(name)}</p>
        <TryShown shown={shown} picture={picture} layout="page" />
      </div>
      <Link className="button-primary try-again" to={againPath}>
        {fromBoards.again.tryAgain}
      </Link>
    </section>
  );
}

/** What the right side of the page is given, whether the student works on screen or on paper. */
export interface PaperProps {
  questionId: string;
  ceilingReached: boolean;
  /** The question's parts; empty while none have been read, and for a question without parts. */
  parts: Part[];
  /** The topic of the syllabus each part is on, for the companion's "Explore this concept". */
  topics: QuestionTopics;
  /** Told which part the student is on, when the page opens and whenever it changes. */
  onCurrentPart: (label: string | undefined) => void;
  /** Told which parts have something written under them. */
  onStartedParts: (labels: readonly string[]) => void;
  /** The paper puts its way of going to a part here. */
  goToPart: RefObject<((label: string) => void) | null>;
  /** Whether the question's mark scheme is with it, for the companion (./Companion.tsx). */
  scheme: "with" | "coming" | "without" | "said-none";
  /** Opens the chooser for the question's mark scheme. */
  onAddScheme?: () => void;
  /** The student says they have no mark scheme for the question's paper. */
  onNoSchemeForPaper?: () => void;
  /** What the Stuck menu can show of the mark scheme (./Stuck.tsx). */
  schemeLines: SchemeReady;
  schemeWhole: SchemeReady;
  /** When the question was skipped, as it stood when the page opened; null when it was not. */
  skippedAt: number | null;
  /** Where "Back to the desk" goes after a skip. */
  deskPath: string;
  /** Which try of the question is on the page (worker/migrations/0013_tries.sql). */
  tryNumber: number;
  /** Reading the whole mark scheme now would bring the question back to the desk in a few days. */
  comesBack: boolean;
  /** Set while that try is still to be started, on a clean page: starts it, and resolves to whether it is started now. */
  begin?: () => Promise<boolean>;
  /** Where "Start on a clean page instead" goes. */
  cleanPagePath: string;
  /** The try before this one, when it was written on screen: its page, for the companion to set this try against. */
  earlierForLook?: EarlierForLook;
  /** Lays the try before this one beside the working ("See both tries"), when there is one. */
  onSeeBoth?: () => void;
  /**
   * Set while the question's paper is worked straight through (board:
   * WholeScreen): the companion's corner is quiet, and holds "I'm done",
   * which this is.
   */
  onDone?: () => void;
  /** Opens the companion's card on what it said about this working while the page was closed. */
  openOnLast?: boolean;
  /** Set while the companion may still ask "How's it going?" on this question: told once it has. */
  onCheckedIn?: () => void;
}

/** A paper being worked straight through, as a question's page is told of it (worker/src/app/questions.ts). */
interface Sitting {
  place: number;
  flagged: boolean;
  questions: { id: string; place: number; number: string | null; written: boolean; flagged: boolean }[];
}

function Paper(props: PaperProps) {
  const ink = useInkPage(props.questionId, { tryNumber: props.tryNumber, begin: props.begin });
  return (
    <section className="paper question-paper" aria-label={fromBoards.paperLabel}>
      {ink && <Working ink={ink} {...props} />}
    </section>
  );
}

function Working(props: PaperProps & { ink: OpenInkPage }) {
  const { ink, parts } = props;
  const { page, typed, view, changed } = ink;
  /** Goes up with every change to the ink or the typing, for what has to look at the page again. */
  const [changes, setChanges] = useState(0);
  /** The companion's notes put their own redraw here, so they follow the paper. */
  const followPaper = useRef<(() => void) | null>(null);
  const [tool, setTool] = useState<Tool>("pen");
  const [selection, setSelection] = useState<Selection>(NOTHING_SELECTED);
  const [revision, setRevision] = useState(0);
  /** For the companion, which moves the page so its card does not cover its notes. */
  const redrawPaper = useCallback(() => setRevision((value) => value + 1), []);
  const [canUndo, setCanUndo] = useState(false);
  /** Nothing written or typed yet: the paper says what it is for. */
  const [empty, setEmpty] = useState(() => page.isEmpty() && typed.lines.length === 0);
  const [typing, setTyping] = useState(false);
  /** "Type only" (board: PenSpotted): the Pen tool draws nothing until its button is pressed again. */
  const [typeOnly, setTypeOnly] = useState(() => remembered(TYPE_ONLY));
  const [penCard, setPenCard] = useState(false);
  const [hintOpen, setHintOpen] = useState(() => {
    try {
      return localStorage.getItem(HINT_SEEN) === null;
    } catch {
      return false;
    }
  });
  const paper = useRef<HTMLDivElement>(null);

  // "Skip for now" (./Companion.tsx). The question is marked as skipped
  // until the student undoes that or writes on the page again.
  const { questionId } = props;
  const { skippedAt, skip, takeUp } = useSkip(questionId, props.skippedAt);

  // The companion asks how it is going sooner when the student keeps rubbing things out (./check-in.ts).
  const rubbedOutAt = useRef<number[]>([]);
  const [rubbingOut, setRubbingOut] = useState(false);
  const rubbedOut = useCallback(() => {
    rubbedOutAt.current = recentErasings(rubbedOutAt.current, Date.now());
    setRubbingOut(rubbedOutAt.current.length >= CHECK_IN.erasings);
  }, []);

  /** The ink or the typing changed, here or on the surface: save it and refresh what depends on it. */
  const onChange = useCallback(() => {
    setRubbingOut(false);
    setCanUndo(page.canUndo());
    setEmpty(page.isEmpty() && typed.lines.length === 0);
    setChanges((count) => count + 1);
    changed();
    // Writing on a skipped question takes it up again.
    takeUp();
  }, [page, typed, changed, takeUp]);

  const undo = useCallback(() => {
    if (!undoStep(page, typed)) return;
    setSelection(NOTHING_SELECTED);
    setRevision((value) => value + 1);
    onChange();
  }, [page, typed, onChange]);

  const deleteSelection = useCallback(() => {
    if (isEmptySelection(selection)) return;
    deleteSelected(page, typed, selection);
    setSelection(NOTHING_SELECTED);
    setRevision((value) => value + 1);
    onChange();
    rubbedOut();
  }, [page, typed, selection, onChange, rubbedOut]);

  const pickTool = useCallback((next: Tool) => {
    setTool(next);
    if (next !== "select") setSelection(NOTHING_SELECTED);
    // Picking the pen is how "Type only" is turned off again.
    if (next === "pen") {
      setTypeOnly(false);
      remember(TYPE_ONLY, false);
    }
  }, []);

  // The question's parts on this page (board: PracticePartB). Every part is
  // worked on the same page; a part starts at its mark, a small grey label.
  // The first part's label is drawn above where writing starts without being
  // kept: only a part the student started later has a place of its own.
  const onPage = ink.parts;
  const known = parts.some((part) => part.label === onPage.current);
  const current = known ? (onPage.current as string) : parts[0]?.label;
  const { onCurrentPart } = props;
  useEffect(() => onCurrentPart(current), [onCurrentPart, current]);

  /** The lowest thing on the page, in page units: ink, typing or a mark. */
  const lowest = () =>
    Math.max(
      0,
      ...linesOf(page, measured(typed.lines)).map((line) => line.rect[3]),
      ...onPage.marks.map((mark) => mark.y + MARK_APART - MARK_GAP),
    );

  /** Makes `label` the current part. A part met for the first time gets its mark under everything written so far. */
  const goTo = (label: string) => {
    const first = parts[0]?.label;
    if (!parts.some((part) => part.label === label)) return;
    // A part that was opened and left with nothing written under it gives its
    // place back, so stepping through the parts leaves no empty stretches.
    const lines = linesOf(page, measured(typed.lines));
    const inOrder = [...onPage.marks].sort((a, b) => a.y - b.y);
    onPage.marks = inOrder.filter((each, at) => {
      if (each.label === label) return true;
      const until = inOrder[at + 1]?.y ?? Number.POSITIVE_INFINITY;
      return lines.some((line) => line.rect[3] > each.y && line.rect[1] < until);
    });
    let mark = onPage.marks.find((each) => each.label === label);
    if (!mark && label !== first) {
      mark = { label, y: Math.round(lowest() + MARK_GAP) };
      onPage.marks.push(mark);
    }
    onPage.current = label;
    changed();
    // Bring the part's label into view when it is off the paper or low on it.
    const y = mark?.y ?? FIRST_MARK_Y;
    const [, top] = view.toScreen(0, y) as unknown as [number, number];
    const height = paper.current?.clientHeight ?? 0;
    if (top < MARK_FROM_TOP / 2 || top > height * 0.6) view.pan(0, MARK_FROM_TOP - top);
    setRevision((value) => value + 1);
  };
  props.goToPart.current = goTo;

  const index = parts.findIndex((part) => part.label === current);
  const nextPart = index >= 0 ? parts[index + 1]?.label : undefined;

  // The page as the companion's corner looks at it, with its notes beside the lines.
  const look = useInkLook({
    questionId,
    ink,
    changes,
    follow: followPaper,
    redraw: redrawPaper,
    currentPart: current,
    earlier: props.earlierForLook,
  });

  // What the surface draws. `changes` and `revision` are read so the hint goes once something is written.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the page and the marks change in place; `changes` and `revision` say when
  const marks = useMemo((): SurfaceMark[] => {
    if (parts.length === 0) return [];
    const first = parts[0] as Part;
    const placed = onPage.marks
      .filter((mark) => mark.label !== first.label && parts.some((part) => part.label === mark.label))
      .sort((a, b) => a.y - b.y);
    const lines = linesOf(page, measured(typed.lines));
    return [
      { label: first.label, y: FIRST_MARK_Y, rule: false },
      ...placed.map((mark, at) => {
        const until = placed[at + 1]?.y ?? Number.POSITIVE_INFINITY;
        const written = lines.some((line) => line.rect[3] > mark.y && line.rect[1] < until);
        return {
          label: mark.label,
          y: mark.y,
          rule: true,
          hint: written || typing ? undefined : fromBoards.writePartHere(mark.label),
        };
      }),
    ];
  }, [parts, onPage, page, typed, changes, revision, typing]);

  // Which parts have something written under them, for the list of parts. Kept as one string so it only reports a change.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the page and the marks change in place; `changes` and `revision` say when
  const started = useMemo(() => {
    const first = parts[0];
    if (!first) return "";
    const lines = linesOf(page, measured(typed.lines));
    const sections = [
      { label: first.label, from: Number.NEGATIVE_INFINITY },
      ...onPage.marks
        .filter((mark) => mark.label !== first.label && parts.some((part) => part.label === mark.label))
        .sort((a, b) => a.y - b.y)
        .map((mark) => ({ label: mark.label, from: mark.y })),
    ];
    return sections
      .filter((section, at) => {
        const until = sections[at + 1]?.from ?? Number.POSITIVE_INFINITY;
        return lines.some((line) => line.rect[3] > section.from && line.rect[1] < until);
      })
      .map((section) => section.label)
      .join("\n");
  }, [parts, onPage, page, typed, changes, revision]);
  const { onStartedParts } = props;
  useEffect(() => onStartedParts(started === "" ? [] : started.split("\n")), [onStartedParts, started]);

  /** The first stroke made with a real pen on this device brings up the pen card, once. */
  function onPointerKind(kind: string) {
    if (kind === "pen" && tool === "pen" && !typeOnly && !remembered(PEN_SEEN)) setPenCard(true);
  }

  function closePenCard(only: boolean) {
    setPenCard(false);
    remember(PEN_SEEN, true);
    if (only) {
      setTypeOnly(true);
      remember(TYPE_ONLY, true);
    }
  }

  // Keys reach every tool, for a pen tablet beside a keyboard (boards, "Three ways in, one page").
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) return;
      // A letter pressed on one of the page's other buttons or links (Show my
      // working, Back to it, a note) is not a tool change. On the toolbar it
      // is: a tool tapped with the pen keeps the focus there.
      const onOtherControl =
        event.target instanceof Element &&
        event.target.closest("button, a") !== null &&
        event.target.closest(".toolbar") === null;
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "z") {
        event.preventDefault();
        undo();
      } else if (event.metaKey || event.ctrlKey || event.altKey || onOtherControl) {
        return;
      } else if (event.key === "Backspace" || event.key === "Delete") {
        deleteSelection();
      } else if (event.key.toLowerCase() === "p") {
        pickTool("pen");
      } else if (event.key.toLowerCase() === "e") {
        pickTool("eraser");
      } else if (event.key.toLowerCase() === "s") {
        pickTool("select");
      } else if (event.key === "Escape") {
        setSelection(NOTHING_SELECTED);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [undo, deleteSelection, pickTool]);

  /** The paper's dots move and grow with the page, so the page feels like one sheet. */
  const onView = useCallback((current: InkViewport) => {
    const element = paper.current?.parentElement;
    if (!element) return;
    const size = DOT_GRID * current.scale;
    element.style.backgroundSize = `${size}px ${size}px`;
    element.style.backgroundPosition = `${current.offsetX}px ${current.offsetY}px`;
    followPaper.current?.();
  }, []);

  function closeHint() {
    setHintOpen(false);
    // The OK button goes with the hint; the tool in use takes the focus, so
    // a keyboard does not have to start again from the top of the page. Done
    // now, while OK still has it: later, it could take the focus from the
    // typing box the student has opened in the meantime.
    document.querySelector<HTMLElement>('.toolbar-button[aria-pressed="true"]')?.focus();
    try {
      localStorage.setItem(HINT_SEEN, "1");
    } catch {
      // Without storage the hint simply shows again next time.
    }
  }

  const { tools } = fromBoards;
  const hints = [
    [tools.pen.name, tools.pen.hint],
    [tools.eraser.name, tools.eraser.hint],
    [tools.select.name, firstMilestone.selectHint],
    [tools.undo.name, tools.undo.hint],
  ] as const;

  return (
    <div ref={paper} className="question-surface">
      {/* Before the surface, so that the first stroke is drawn over it. */}
      {empty && !typing && <div className="paper-empty">{fromBoards.emptyPaper}</div>}
      <InkSurface
        page={page}
        typed={typed}
        view={view}
        tool={tool}
        typeOnly={typeOnly}
        selection={selection}
        onSelect={setSelection}
        onChange={onChange}
        onErased={rubbedOut}
        onPointerKind={onPointerKind}
        onTyping={setTyping}
        typingLabel={drafts.typingLabel}
        onView={onView}
        marks={marks}
        revision={revision}
        selectionActions={
          <button className="button-quiet" type="button" onClick={deleteSelection}>
            {drafts.deleteSelection}
          </button>
        }
      />
      {props.onDone ? (
        // Board: WholeScreen. The companion says nothing until the student is done.
        <div className="corner sitting-corner">
          <p className="sitting-quiet">
            <span className="sitting-quiet-dot" aria-hidden="true" />
            {paperCopy.screen.quiet}
          </p>
          <button className="button-primary sitting-done" type="button" onClick={props.onDone}>
            {paperCopy.screen.done}
          </button>
        </div>
      ) : (
        <Companion
          openOnLast={props.openOnLast}
          questionId={props.questionId}
          working={look}
          ceilingReached={props.ceilingReached}
          cornerTaken={penCard}
          changes={changes}
          checkIn={
            props.onCheckedIn && {
              pauseMs: rubbingOut ? CHECK_IN.afterErasingMs : CHECK_IN.pauseMs,
              onAsked: props.onCheckedIn,
            }
          }
          currentPart={current}
          topics={props.topics}
          nextPart={nextPart}
          onNextPart={nextPart ? () => goTo(nextPart) : undefined}
          scheme={props.scheme}
          onAddScheme={props.onAddScheme}
          onNoSchemeForPaper={props.onNoSchemeForPaper}
          schemeLines={props.schemeLines}
          schemeWhole={props.schemeWhole}
          skipped={skippedAt !== null}
          onSkip={skip}
          deskPath={props.deskPath}
          begin={props.begin}
          onSeeBoth={props.onSeeBoth}
          comesBack={props.comesBack}
        />
      )}
      {/* Board: PracticeReturn. Only for a skip from before the page was opened: one made now has the companion's card. */}
      {skippedAt !== null && skippedAt === props.skippedAt && (
        <p className="left-here">
          {leftHere(skippedAt)}
          {!empty && <Link to={props.cleanPagePath}>{fromBoards.again.cleanPageInstead}</Link>}
        </p>
      )}
      <Toolbar tool={tool} onTool={pickTool} onUndo={undo} canUndo={canUndo} penOff={typeOnly} />
      {/* One card at a time: the pen card waits for the tools' card to be closed. */}
      {penCard && !hintOpen && (
        <section className="pen-spotted" aria-labelledby="pen-spotted-title">
          <h2 id="pen-spotted-title">{fromBoards.penSpotted.title}</h2>
          <p>{fromBoards.penSpotted.body}</p>
          <div className="pen-spotted-actions">
            <button
              className="button-primary pen-spotted-ok"
              type="button"
              onClick={() => closePenCard(false)}
            >
              {fromBoards.penSpotted.ok}
            </button>
            <button className="pen-spotted-type-only" type="button" onClick={() => closePenCard(true)}>
              {fromBoards.penSpotted.typeOnly}
            </button>
          </div>
        </section>
      )}
      {hintOpen && (
        <aside className="tools-hint" aria-label={fromBoards.hintLabel}>
          {hints.map(([name, hint]) => (
            <div className="tools-hint-row" key={name}>
              <strong>{name}</strong>
              <span>{hint}</span>
            </div>
          ))}
          <div>
            <button className="button-primary tools-hint-ok" type="button" onClick={closeHint}>
              {fromBoards.hintOk}
            </button>
          </div>
        </aside>
      )}
    </div>
  );
}
