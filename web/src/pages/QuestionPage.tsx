import { useCallback, useEffect, useRef, useState } from "react";
import { Link, Navigate, useParams } from "react-router";
import type { InkViewport } from "../../../core/pkg/ink_core.js";
import { api } from "../api";
import { InkSurface, type Tool } from "../canvas/InkSurface";
import { type OpenInkPage, useInkPage } from "../canvas/useInkPage";
import { Toolbar } from "../components/Toolbar";
import { fromBoards as deskCopy } from "../copy/desk";
import { drafts, firstMilestone, fromBoards } from "../copy/practice";
import "./QuestionPage.css";

/** The dots on the paper are this far apart at zoom 1 (docs/design.md). */
const DOT_GRID = 24;
const HINT_SEEN = "tools-hint-seen";

/**
 * Boards: Practice, UploadOpen and ToolsHint. The way back to the desk, the
 * student's own photo of the question on the left, and the scratch paper
 * with its tools on the right. "Show my working" comes in T8.
 *
 * Left out because their features are not built yet: the On paper / On
 * screen switch, the formula sheet, "About this kind of question", the strip
 * that lists what was brought, the "=" tool and "Stuck?".
 */
export function QuestionPage() {
  const { id = "" } = useParams();
  const [state, setState] = useState<"loading" | "found" | "missing">("loading");

  useEffect(() => {
    let current = true;
    api.questions[":id"]
      .$get({ param: { id } })
      .then((response) => current && setState(response.ok ? "found" : "missing"))
      .catch(() => current && setState("missing"));
    return () => {
      current = false;
    };
  }, [id]);

  // Deleted, someone else's, or never existed: back to the desk.
  if (state === "missing") return <Navigate to="/desk" replace />;

  return (
    <div className="question-page">
      <header className="question-header">
        <Link className="question-back" to="/desk">
          {deskCopy.question.back}
        </Link>
      </header>
      <div className="question-body">
        <aside className="question-aside">
          <div className="question-card">
            {state === "found" && (
              <img
                className="question-photo"
                src={`/api/questions/${id}/image`}
                alt={deskCopy.question.photoLabel}
              />
            )}
          </div>
        </aside>
        {/* Keyed by question, so each one opens with its own ink and tools. */}
        {state === "found" && <Paper key={id} questionId={id} />}
      </div>
    </div>
  );
}

function Paper({ questionId }: { questionId: string }) {
  const ink = useInkPage(questionId);
  return (
    <section className="paper question-paper" aria-label={fromBoards.paperLabel}>
      {ink && <Working ink={ink} />}
    </section>
  );
}

function Working({ ink }: { ink: OpenInkPage }) {
  const { page, view, changed } = ink;
  const [tool, setTool] = useState<Tool>("pen");
  const [selection, setSelection] = useState<number[]>([]);
  const [revision, setRevision] = useState(0);
  const [canUndo, setCanUndo] = useState(false);
  const [hintOpen, setHintOpen] = useState(() => {
    try {
      return localStorage.getItem(HINT_SEEN) === null;
    } catch {
      return false;
    }
  });
  const paper = useRef<HTMLDivElement>(null);

  /** The ink changed, here or on the surface: save it and refresh what depends on it. */
  const onChange = useCallback(() => {
    setCanUndo(page.canUndo());
    changed();
  }, [page, changed]);

  const undo = useCallback(() => {
    if (page.undo() < 0) return;
    setSelection([]);
    setRevision((value) => value + 1);
    onChange();
  }, [page, onChange]);

  const deleteSelection = useCallback(() => {
    if (selection.length === 0) return;
    page.deleteStrokes(new Uint32Array(selection));
    setSelection([]);
    setRevision((value) => value + 1);
    onChange();
  }, [page, selection, onChange]);

  const pickTool = useCallback((next: Tool) => {
    setTool(next);
    if (next !== "select") setSelection([]);
  }, []);

  // Keys reach every tool, for a pen tablet beside a keyboard (boards, "Three ways in, one page").
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) return;
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "z") {
        event.preventDefault();
        undo();
      } else if (event.metaKey || event.ctrlKey || event.altKey) {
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
        setSelection([]);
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
  }, []);

  function closeHint() {
    setHintOpen(false);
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
      <InkSurface
        page={page}
        view={view}
        tool={tool}
        selection={selection}
        onSelect={setSelection}
        onChange={onChange}
        onView={onView}
        revision={revision}
        selectionActions={
          <button className="button-quiet" type="button" onClick={deleteSelection}>
            {drafts.deleteSelection}
          </button>
        }
      />
      <Toolbar tool={tool} onTool={pickTool} onUndo={undo} canUndo={canUndo} />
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
