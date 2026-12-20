import { useEffect, useId, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import { SiteNote } from "../components/SiteNote";
import { TopBar } from "../components/TopBar";
import { drafts, fromBoards } from "../copy/learn";
import { startExploring } from "../learn";
import { usePageTitle } from "../page-title";
import { useLearn } from "./Learn";
import "./Learn.css";

/**
 * Board: Syllabus. Every topic, in the syllabus's own groups, to pick one to
 * explore (docs/spec.md, "学习板块": "学生挑知识点时可以查整份大纲"). A topic the
 * student has a page for carries a violet dot. A topic with narrower parts
 * opens them under its row: one of the parts, or "Not sure, start anywhere",
 * which explores the topic as a whole.
 *
 * Picking a topic starts an exploration. The companion writes the first
 * question before the next page opens, which takes a few seconds: until
 * then the pill that was tapped shows that something is happening and the
 * others wait.
 */
export function Syllabus() {
  const { syllabus } = fromBoards;
  usePageTitle(syllabus.title);
  const [attempt, setAttempt] = useState(0);
  const data = useLearn(attempt);
  const navigate = useNavigate();
  const { hash } = useLocation();
  const findId = useId();
  const [find, setFind] = useState("");
  /** The topic whose narrower parts are open. */
  const [open, setOpen] = useState<string | null>(null);
  /** The topic an exploration is being started for. */
  const [starting, setStarting] = useState<string | null>(null);
  const [note, setNote] = useState<string>();
  const loaded = typeof data === "object";

  // Coming from a group's name on the Learn page: bring that group into view.
  useEffect(() => {
    if (loaded && hash) document.getElementById(hash.slice(1))?.scrollIntoView();
  }, [loaded, hash]);

  async function start(topic: string) {
    if (starting) return;
    setStarting(topic);
    setNote(undefined);
    const started = await startExploring(topic);
    if (started.is === "started") {
      navigate(`/learn/explore/${started.exploration.id}`, { state: started.exploration });
      return;
    }
    setStarting(null);
    setNote(started.is === "enough" ? drafts.enoughToday : drafts.startFailed);
  }

  const wanted = find.trim().toLowerCase();
  const matches = (name: string) => wanted === "" || name.toLowerCase().includes(wanted);

  /** A topic to tap. `busy` while its exploration is being started. */
  const pill = (topic: { id: string; name: string; page: boolean; higher?: boolean }, onPick: () => void) => (
    <button
      className="learn-pill"
      type="button"
      key={topic.id}
      onClick={onPick}
      disabled={starting !== null && starting !== topic.id}
      aria-busy={starting === topic.id}
    >
      {starting === topic.id ? (
        <span aria-hidden="true" className="learn-has-page learn-thinking" />
      ) : (
        topic.page && <span aria-hidden="true" className="learn-has-page" />
      )}
      {topic.name}
      {topic.page && <span className="sr-only">, {syllabus.hasPage}</span>}
      {topic.higher && <span className="learn-higher">{syllabus.higher}</span>}
    </button>
  );

  return (
    <div className="learn-page">
      <TopBar current="learn" />
      <main className="syllabus-main">
        <div className="syllabus-head">
          <div>
            <Link className="syllabus-back" to="/learn">
              {syllabus.back}
            </Link>
            <h1 className="syllabus-title">{syllabus.title}</h1>
          </div>
          <div className="syllabus-tools">
            <span className="syllabus-legend">
              <span aria-hidden="true" className="learn-has-page" />
              {syllabus.hasPage}
            </span>
            <label className="sr-only" htmlFor={findId}>
              {syllabus.find}
            </label>
            <input
              className="syllabus-find"
              id={findId}
              type="text"
              placeholder={syllabus.find}
              value={find}
              onChange={(event) => setFind(event.target.value)}
            />
          </div>
        </div>
        {starting && (
          <p className="sr-only" role="status">
            {drafts.thinking}
          </p>
        )}
        {note && <SiteNote>{note}</SiteNote>}
        {data === "failed" && (
          <SiteNote
            action={
              <button className="button-quiet" type="button" onClick={() => setAttempt((count) => count + 1)}>
                {drafts.tryAgain}
              </button>
            }
          >
            {drafts.openFailed}
          </SiteNote>
        )}
        {typeof data === "object" && (
          <div className="syllabus-groups">
            {data.groups.map((group) => {
              // While a word is being looked for, a topic shows when it or one of its parts has the word.
              const shown = group.topics.filter(
                (topic) => matches(topic.name) || topic.parts.some((part) => matches(part.name)),
              );
              if (shown.length === 0) return null;
              const opened = shown.find(
                (topic) => topic.parts.length > 0 && (topic.id === open || wanted !== ""),
              );
              return (
                <section className="syllabus-group" id={group.id} key={group.id}>
                  <h2 className="syllabus-group-name">{group.name}</h2>
                  <div className="syllabus-topics">
                    {shown.map((topic) =>
                      topic.parts.length > 0 ? (
                        <button
                          className={opened?.id === topic.id ? "learn-pill learn-pill-open" : "learn-pill"}
                          type="button"
                          key={topic.id}
                          aria-expanded={opened?.id === topic.id}
                          aria-controls={`parts-${topic.id}`}
                          disabled={starting !== null}
                          onClick={() => setOpen(open === topic.id ? null : topic.id)}
                        >
                          {topic.page && <span aria-hidden="true" className="learn-has-page" />}
                          {topic.name}
                          {topic.higher && <span className="learn-higher">{syllabus.higher}</span>}
                        </button>
                      ) : (
                        pill(topic, () => void start(topic.id))
                      ),
                    )}
                  </div>
                  {opened && (
                    <div className="syllabus-parts" id={`parts-${opened.id}`}>
                      <div className="syllabus-parts-which">{syllabus.whichPart(opened.name)}</div>
                      <div className="syllabus-topics">
                        {opened.parts.map((part) => pill(part, () => void start(part.id)))}
                        {pill(
                          { id: opened.id, name: syllabus.anywhere, page: false },
                          () => void start(opened.id),
                        )}
                      </div>
                    </div>
                  )}
                </section>
              );
            })}
          </div>
        )}
      </main>
    </div>
  );
}
