import { useCallback, useEffect, useRef, useState } from "react";
import { Link, Navigate, useParams } from "react-router";
import type { InkViewport } from "../../../core/pkg/ink_core.js";
import { api } from "../api";
import { InkSurface, type Tool } from "../canvas/InkSurface";
import {
  deleteSelection as deleteSelected,
  isEmptySelection,
  NOTHING_SELECTED,
  type Selection,
  undo as undoStep,
} from "../canvas/typed";
import { type OpenInkPage, useInkPage } from "../canvas/useInkPage";
import { SiteNote } from "../components/SiteNote";
import { Toolbar } from "../components/Toolbar";
import { fromBoards as deskCopy, drafts as deskDrafts } from "../copy/desk";
import { drafts, firstMilestone, fromBoards } from "../copy/practice";
import { usePageTitle } from "../page-title";
import { Companion } from "./Companion";
import { momentOf } from "./Desk";
import { type Part, QuestionParts } from "./QuestionParts";
import "./QuestionPage.css";

/** The dots on the paper are this far apart at zoom 1 (docs/design.md). */
const DOT_GRID = 24;
const HINT_SEEN = "tools-hint-seen";
/** Kept in this browser: the pen card has been answered, and "Type only" is on. */
const PEN_SEEN = "pen-spotted-seen";
const TYPE_ONLY = "type-only";

/** While a question's parts are being read, the page asks again this often, and this many times. */
const ASK_PARTS_EVERY_MS = 1500;
const ASK_PARTS_TIMES = 20;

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

/**
 * Boards: Practice, UploadOpen, ToolsHint and PenSpotted. The way back to
 * the desk, the student's own photo of the question on the left, and the
 * scratch paper with its tools on the right. The companion's corner of the
 * paper is in Companion.tsx.
 *
 * Under the photo are the question's parts, once they have been read
 * (./QuestionParts.tsx). They stay at the foot of the question's column
 * while the photo scrolls, since a question cut from a paper is often
 * taller than the screen.
 *
 * Left out because their features are not built yet: the On paper / On
 * screen switch, the formula sheet, "About this kind of question", the strip
 * that lists what was brought, the "=" tool and "Stuck?".
 */
export function QuestionPage() {
  const { id = "" } = useParams();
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
  /** How the reading of the parts stands (worker/migrations/0007_question_parts.sql). */
  const [read, setRead] = useState<string>();
  /** The part the student is on. It is the first until they pick another. */
  const [currentPart, setCurrentPart] = useState<string>();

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
        setRead(question.read);
        setState("found");
      })
      .catch(() => current && setState("failed"));
    return () => {
      current = false;
    };
  }, [id, attempt]);

  // A question that was just brought is read in the background: ask again until its parts are in.
  const reading = state === "found" && (read === "waiting" || read === "reading");
  useEffect(() => {
    if (!reading) return;
    let asked = 0;
    const timer = window.setInterval(async () => {
      asked += 1;
      if (asked >= ASK_PARTS_TIMES) window.clearInterval(timer);
      try {
        const response = await api.questions[":id"].$get({ param: { id } });
        if (!response.ok) return;
        const question = await response.json();
        setParts(question.parts);
        setRead(question.read);
      } catch {
        // The next ask may get through; the question works without its parts meanwhile.
      }
    }, ASK_PARTS_EVERY_MS);
    return () => window.clearInterval(timer);
  }, [reading, id]);

  // Deleted, someone else's, or never existed: back to the desk.
  if (state === "missing") return <Navigate to="/desk" replace />;

  return (
    <div className="question-page">
      <header className="question-header">
        <Link className="question-back" to="/desk">
          {deskCopy.question.back}
        </Link>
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
          <aside className="question-aside" tabIndex={0}>
            <div className="question-card">
              {state === "found" && (
                <img
                  className="question-photo"
                  src={`/api/questions/${id}/image`}
                  alt={deskCopy.question.photoLabel}
                />
              )}
            </div>
            {state === "found" && parts && (
              <QuestionParts
                // Keyed by how the reading stands, so the card starts from the parts as they were read.
                key={`${id}:${read}`}
                questionId={id}
                parts={parts}
                unsure={read === "unsure"}
                current={currentPart ?? parts[0]?.label}
                onCurrent={setCurrentPart}
                onChecked={(checked) => {
                  setParts(checked);
                  setRead("read");
                }}
              />
            )}
          </aside>
          {/* Keyed by question, so each one opens with its own ink and tools. */}
          {state === "found" && <Paper key={id} questionId={id} ceilingReached={ceilingReached} />}
        </div>
      )}
    </div>
  );
}

function Paper({ questionId, ceilingReached }: { questionId: string; ceilingReached: boolean }) {
  const ink = useInkPage(questionId);
  return (
    <section className="paper question-paper" aria-label={fromBoards.paperLabel}>
      {ink && <Working ink={ink} questionId={questionId} ceilingReached={ceilingReached} />}
    </section>
  );
}

function Working(props: { ink: OpenInkPage; questionId: string; ceilingReached: boolean }) {
  const { ink } = props;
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

  /** The ink or the typing changed, here or on the surface: save it and refresh what depends on it. */
  const onChange = useCallback(() => {
    setCanUndo(page.canUndo());
    setEmpty(page.isEmpty() && typed.lines.length === 0);
    setChanges((count) => count + 1);
    changed();
  }, [page, typed, changed]);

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
  }, [page, typed, selection, onChange]);

  const pickTool = useCallback((next: Tool) => {
    setTool(next);
    if (next !== "select") setSelection(NOTHING_SELECTED);
    // Picking the pen is how "Type only" is turned off again.
    if (next === "pen") {
      setTypeOnly(false);
      remember(TYPE_ONLY, false);
    }
  }, []);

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
        onPointerKind={onPointerKind}
        onTyping={setTyping}
        typingLabel={drafts.typingLabel}
        onView={onView}
        revision={revision}
        selectionActions={
          <button className="button-quiet" type="button" onClick={deleteSelection}>
            {drafts.deleteSelection}
          </button>
        }
      />
      <Companion
        questionId={props.questionId}
        ink={ink}
        ceilingReached={props.ceilingReached}
        changes={changes}
        follow={followPaper}
        cornerTaken={penCard}
        redraw={redrawPaper}
      />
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
