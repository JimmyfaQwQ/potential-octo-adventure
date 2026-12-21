import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { Link, Navigate, useNavigate, useParams } from "react-router";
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
import { type OpenInkPage, useInkPageAt } from "../canvas/useInkPage";
import { SiteNote } from "../components/SiteNote";
import { Toolbar } from "../components/Toolbar";
import { TopBar } from "../components/TopBar";
import { drafts, fromBoards } from "../copy/learn";
import { drafts as practiceDrafts } from "../copy/practice";
import { firstSentences, pageDay, startExploring } from "../learn";
import { usePageTitle } from "../page-title";
import { dateOf } from "../when";
import "./Learn.css";

/**
 * Board: Topic. A topic's page in the student's notebook (docs/spec.md,
 * "学习板块"): the same dotted paper as a question's page, with the picture
 * the companion gave last pinned on it, and room for the student to go on
 * writing. Beside the paper are the questions the student has brought on
 * the topic, each a way back to it, and the pictures from earlier
 * explorations.
 * "Explore again" starts a new exploration of the topic; its picture takes
 * the place of this one, which joins the earlier ones.
 *
 * The picture's card lies on the paper and moves with it, like something
 * pinned to the sheet.
 *
 * Left out because their features are not built (docs/milestones.md, step
 * ten): what the student drew while exploring, "Another way to see it", the
 * companion's dot and "Show my working" on this page, and in the column
 * beside it "Where to read more", "In exams" and the strange question.
 */

/** A topic's page as the backend tells it (worker/src/app/learn.ts). */
interface TopicData {
  topic: { id: string; name: string };
  picture: { exploration: string; text: string; at: number } | null;
  earlier: { text: string; at: number }[];
  /** The questions brought on this topic or a narrower one inside it, the latest first. */
  questions: { id: string; title: string | null; broughtAt: number }[];
  written: boolean;
}

type Shown =
  | { state: "loading" }
  | { state: "away" }
  | { state: "failed" }
  | { state: "open"; data: TopicData };

/** The paper's dots are this far apart at no zoom (styles/tokens.css, --paper-grid). */
const DOT_GRID = 24;

function Surface({ ink, card }: { ink: OpenInkPage; card: ReactNode }) {
  const { page, typed, view, changed } = ink;
  const [tool, setTool] = useState<Tool>("pen");
  const [selection, setSelection] = useState<Selection>(NOTHING_SELECTED);
  const [revision, setRevision] = useState(0);
  const [canUndo, setCanUndo] = useState(() => page.canUndo());
  const surface = useRef<HTMLDivElement>(null);
  const pinned = useRef<HTMLDivElement>(null);

  const onChange = useCallback(() => {
    setCanUndo(page.canUndo());
    changed();
  }, [page, changed]);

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
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      // Keys typed into a line on the page belong to that line.
      if (event.target instanceof HTMLInputElement) return;
      if ((event.metaKey || event.ctrlKey) && event.key === "z") {
        event.preventDefault();
        undo();
      } else if (event.key === "Backspace" || event.key === "Delete") {
        deleteSelection();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [undo, deleteSelection]);

  /** The dots and the pinned card follow the paper as it is moved and zoomed. */
  const onView = useCallback((current: InkViewport) => {
    const paper = surface.current?.parentElement;
    if (paper) {
      const size = DOT_GRID * current.scale;
      paper.style.backgroundSize = `${size}px ${size}px`;
      paper.style.backgroundPosition = `${current.offsetX}px ${current.offsetY}px`;
    }
    if (pinned.current) {
      pinned.current.style.transform = `translate(${current.offsetX}px, ${current.offsetY}px) scale(${current.scale})`;
    }
  }, []);

  return (
    <div ref={surface} className="topic-surface">
      <InkSurface
        page={page}
        typed={typed}
        view={view}
        tool={tool}
        selection={selection}
        onSelect={setSelection}
        onChange={onChange}
        typingLabel={practiceDrafts.typingLabel}
        onView={onView}
        revision={revision}
        selectionActions={
          <button className="button-quiet" type="button" onClick={deleteSelection}>
            {practiceDrafts.deleteSelection}
          </button>
        }
      />
      {card && (
        <div ref={pinned} className="topic-pinned">
          {card}
        </div>
      )}
      <Toolbar tool={tool} onTool={pickTool} onUndo={undo} canUndo={canUndo} />
    </div>
  );
}

function Paper({ topic, card }: { topic: string; card: ReactNode }) {
  const ink = useInkPageAt(`topic:${topic}`, `/api/learn/topics/${topic}/page`);
  return (
    <section className="paper topic-paper" aria-label={fromBoards.topic.paperLabel}>
      {ink && <Surface ink={ink} card={card} />}
    </section>
  );
}

function Topic({ id }: { id: string }) {
  const navigate = useNavigate();
  const [shown, setShown] = useState<Shown>({ state: "loading" });
  /** Goes up to fetch the page again. */
  const [attempt, setAttempt] = useState(0);
  /** An exploration is being started. */
  const [starting, setStarting] = useState(false);
  const [note, setNote] = useState<string>();
  const data = shown.state === "open" ? shown.data : null;
  usePageTitle(data?.topic.name);

  // biome-ignore lint/correctness/useExhaustiveDependencies: `attempt` is how the page is fetched again
  useEffect(() => {
    let current = true;
    (async () => {
      try {
        const response = await api.learn.topics[":topic"].$get({ param: { topic: id } });
        if (response.status === 404) {
          if (current) setShown({ state: "away" });
          return;
        }
        if (!response.ok) throw new Error(String(response.status));
        const topic = (await response.json()) as TopicData;
        if (current) setShown({ state: "open", data: topic });
      } catch {
        if (current) setShown({ state: "failed" });
      }
    })();
    return () => {
      current = false;
    };
  }, [id, attempt]);

  async function again() {
    if (starting) return;
    setStarting(true);
    setNote(undefined);
    const started = await startExploring(id);
    if (started.is === "started") {
      navigate(`/learn/explore/${started.exploration.id}`, { state: started.exploration });
      return;
    }
    setStarting(false);
    setNote(started.is === "enough" ? drafts.enoughToday : drafts.startFailed);
  }

  /** "That's not how I think about it": the picture goes, and the one before it, if there is one, is the latest again. */
  async function notHow(exploration: string) {
    setNote(undefined);
    try {
      const response = await api.learn.explorations[":id"].picture.$delete({ param: { id: exploration } });
      if (!response.ok) throw new Error(String(response.status));
      setAttempt((count) => count + 1);
    } catch {
      setNote(drafts.notSaved);
    }
  }

  if (shown.state === "away") return <Navigate to="/learn" replace />;
  const { topic } = fromBoards;
  const picture = data?.picture ?? null;

  return (
    <div className="topic-page">
      <TopBar current="learn" />
      <div className="topic-head">
        <div>
          <Link className="topic-back" to="/learn">
            {topic.back}
          </Link>
          <h1 className="topic-title">{data?.topic.name}</h1>
        </div>
        {data && (
          <button
            className="topic-again"
            type="button"
            disabled={starting}
            aria-busy={starting}
            onClick={() => void again()}
          >
            {starting && <span aria-hidden="true" className="learn-has-page learn-thinking" />}
            {topic.again}
            {starting && (
              <span className="sr-only" role="status">
                {drafts.thinking}
              </span>
            )}
          </button>
        )}
      </div>
      {(note || shown.state === "failed") && (
        <div className="topic-note">
          <SiteNote>{note ?? drafts.openFailed}</SiteNote>
        </div>
      )}
      {data && (
        <div className="topic-body">
          <Paper
            topic={data.topic.id}
            card={
              picture && (
                <section className="topic-picture" aria-label={drafts.companionLabel}>
                  <div className="topic-picture-head">
                    <span aria-hidden="true" className="companion-dot topic-picture-dot" />
                    <h2 className="topic-picture-title">{topic.picture(dateOf(picture.at))}</h2>
                  </div>
                  <p className="topic-picture-text">{picture.text}</p>
                  <div>
                    <button
                      className="topic-not-how"
                      type="button"
                      onClick={() => void notHow(picture.exploration)}
                    >
                      {topic.notHow}
                    </button>
                  </div>
                </section>
              )
            }
          />
          {(data.questions.length > 0 || data.earlier.length > 0) && (
            <aside className="topic-aside">
              {data.questions.length > 0 && (
                <section className="topic-aside-card">
                  <h2 className="topic-aside-title">{topic.questions}</h2>
                  {data.questions.map((each) => (
                    <Link className="topic-question" key={each.id} to={`/questions/${each.id}`}>
                      <span className="topic-question-name">{each.title ?? drafts.untitled}</span>
                      <span className="topic-question-day">{pageDay(each.broughtAt)}</span>
                    </Link>
                  ))}
                </section>
              )}
              {data.earlier.length > 0 && (
                <section className="topic-aside-card">
                  <h2 className="topic-aside-title">{topic.earlier}</h2>
                  {data.earlier.map((each) => (
                    <p className="topic-earlier" key={each.at}>
                      {topic.earlierLine(dateOf(each.at), firstSentences(each.text))}
                    </p>
                  ))}
                </section>
              )}
            </aside>
          )}
        </div>
      )}
    </div>
  );
}

/** A topic's page, new for each topic. */
export function TopicPage() {
  const { topic = "" } = useParams();
  return <Topic key={topic} id={topic} />;
}
