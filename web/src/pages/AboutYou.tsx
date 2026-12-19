import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router";
import { api } from "../api";
import { SiteNote } from "../components/SiteNote";
import { TopBar } from "../components/TopBar";
import { fromBoards as deskCopy, drafts as deskDrafts } from "../copy/desk";
import { drafts, fromBoards } from "../copy/you";
import { usePageTitle } from "../page-title";
import { dayOf } from "../when";
import "./You.css";

/**
 * Board: AboutYou. What the companion knows about the student, all of it:
 * each thing it has noticed, the questions it comes from ("Why?"), a way to
 * say it is wrong ("Not right"), and a way to delete the lot (docs/spec.md,
 * "Profile").
 *
 * What it has seen in two questions or more is under "Things I've noticed".
 * What it has seen in one question only is kept too, and so it is listed
 * too, in a quieter part of its own that says it is early: the page says
 * "All of it", and the student can call any line wrong (docs/decisions.md,
 * 2026-12-18). "Not right" takes a line down at once, with its evidence;
 * seen again later, it is gathered from nothing.
 *
 * The board does not draw what "Why?" opens. Here it opens, under the line,
 * the tries the line comes from: the question, the day, and the few words
 * the companion kept about what stood on the page.
 *
 * Under those is how the student's calculations have come out lately, which
 * the companion counts to know whether to ask for the number when only the
 * numbers are left on a page (docs/decisions.md, 2026-12-20). No board draws
 * it; it is here because it is kept, and what is kept can be read.
 *
 * Left out because their features are not built yet: "Things you told me"
 * and "What's coming up" (the class, the level, the tests), "What these
 * words mean" (the words describe topics, which wait for the syllabus), and
 * the link to "About the companion".
 */

interface Evidence {
  questionId: string;
  try: number;
  title: string | null;
  kind: "seen" | "gone";
  what: string;
  at: number;
}

interface Observation {
  id: string;
  text: string;
  questions: number;
  fading: boolean;
  evidence: Evidence[];
}

/** How the student's calculations have come out lately (worker/src/app/notice-store.ts). */
interface Calculations {
  rightInARow: number;
  lastWrong: boolean;
  /** After how many right in a row the companion stops asking for the number. */
  goesOnAfter: number;
}

type Known =
  | { state: "loading" }
  | { state: "failed" }
  | {
      state: "open";
      remembers: boolean | null;
      observations: Observation[];
      early: Observation[];
      calculations: Calculations | null;
    };

/** The month an observation was last seen in, for a line that is fading: "October". */
function lastSeenMonth(observation: Observation): string {
  const seen = observation.evidence.filter((entry) => entry.kind === "seen").map((entry) => entry.at);
  return new Date(Math.max(...seen)).toLocaleDateString("en-GB", { month: "long" });
}

/** The lines of one part of the page, each with "Why?" and "Not right". */
function Lines({
  lines,
  early,
  open,
  onToggle,
  onNotRight,
}: {
  lines: Observation[];
  /** These have been seen in fewer questions than make a habit: they are drawn quieter and say so. */
  early: boolean;
  /** The lines whose "Why?" is open. */
  open: readonly string[];
  onToggle: (id: string) => void;
  onNotRight: (id: string) => void;
}) {
  const { about } = fromBoards;
  return (
    <ul className="you-list">
      {lines.map((observation) => {
        const shown = open.includes(observation.id);
        return (
          <li className="you-row" key={observation.id}>
            <div className="you-row-words">
              <p className={early || observation.fading ? "you-line you-line-fading" : "you-line"}>
                {observation.text}
              </p>
              <p className="you-from">
                {early
                  ? about.early(observation.questions)
                  : observation.fading
                    ? about.fading(observation.questions, lastSeenMonth(observation))
                    : about.from(observation.questions)}
              </p>
            </div>
            <div className="you-row-actions">
              <button
                className="you-why"
                type="button"
                aria-expanded={shown}
                aria-controls={`why-${observation.id}`}
                onClick={() => onToggle(observation.id)}
              >
                {about.why}
              </button>
              <button className="you-not-right" type="button" onClick={() => onNotRight(observation.id)}>
                {about.notRight}
              </button>
            </div>
            {shown && (
              <ul className="you-evidence" id={`why-${observation.id}`}>
                {observation.evidence.map((entry) => (
                  <li key={`${entry.questionId}:${entry.try}`}>
                    <span className="you-evidence-where">
                      <Link to={`/questions/${entry.questionId}`}>{entry.title ?? drafts.untitled}</Link>
                      {" · "}
                      {dayOf(entry.at) ?? drafts.today}
                    </span>
                    <span className="you-evidence-what">
                      {entry.kind === "gone" ? `${drafts.notThisTime} ${entry.what}` : entry.what}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </li>
        );
      })}
    </ul>
  );
}

export function AboutYou() {
  const { about } = fromBoards;
  usePageTitle(about.title);
  const [known, setKnown] = useState<Known>({ state: "loading" });
  /** The lines whose "Why?" is open. */
  const [open, setOpen] = useState<readonly string[]>([]);
  /** Something the student asked for did not reach the backend. */
  const [note, setNote] = useState<string>();
  /** "Delete everything you know about me" has been pressed and waits for an answer. */
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const response = await api.you.$get();
      if (!response.ok) throw new Error(String(response.status));
      const you = await response.json();
      setKnown({
        state: "open",
        remembers: you.remembers,
        observations: you.observations,
        early: you.early,
        calculations: you.calculations,
      });
    } catch {
      setKnown({ state: "failed" });
    }
  }, []);
  useEffect(() => void load(), [load]);

  /** "Not right": the line goes at once. If the backend did not hear, it comes back with a word from the site. */
  async function notRight(id: string) {
    if (known.state !== "open") return;
    const before = known;
    setNote(undefined);
    setKnown({
      ...known,
      observations: known.observations.filter((each) => each.id !== id),
      early: known.early.filter((each) => each.id !== id),
    });
    try {
      const response = await api.you.observations[":id"].$delete({ param: { id } });
      if (!response.ok && response.status !== 404) throw new Error(String(response.status));
    } catch {
      setKnown(before);
      setNote(drafts.notSaved);
    }
  }

  async function deleteAll() {
    if (known.state !== "open") return;
    setBusy(true);
    setNote(undefined);
    try {
      const response = await api.you.observations.$delete();
      if (!response.ok) throw new Error(String(response.status));
      setKnown({
        ...known,
        observations: [],
        early: [],
        calculations: known.calculations && { ...known.calculations, rightInARow: 0, lastWrong: false },
      });
    } catch {
      setNote(drafts.notSaved);
    } finally {
      setBusy(false);
      setConfirming(false);
    }
  }

  const toggle = (id: string) =>
    setOpen((current) => (current.includes(id) ? current.filter((each) => each !== id) : [...current, id]));

  /**
   * How the student's calculations have come out, for one the companion
   * remembers: it is kept, so it is read here like everything else.
   */
  const numbers = known.state === "open" && known.remembers ? known.calculations : null;
  const counted = numbers !== null && (numbers.rightInARow > 0 || numbers.lastWrong);

  /** Something is kept, whether or not it has been seen often enough to head the page. */
  const kept =
    known.state === "open" &&
    known.remembers &&
    (known.observations.length + known.early.length > 0 || counted);

  return (
    <div className="you-page">
      <TopBar current="you" />
      <main className="you-main">
        <div className="you-head">
          <span aria-hidden="true" className="companion-dot you-dot" />
          <div className="you-head-words">
            <h1 className="you-title">{about.title}</h1>
            <p className="you-sub">{about.sub}</p>
          </div>
          <Link className="button-quiet you-settings" to="/you/settings">
            {about.settings}
          </Link>
        </div>

        {known.state === "failed" && (
          <SiteNote
            action={
              <button
                className="button-quiet"
                type="button"
                onClick={() => {
                  setKnown({ state: "loading" });
                  void load();
                }}
              >
                {deskDrafts.tryAgain}
              </button>
            }
          >
            {drafts.failed}
          </SiteNote>
        )}
        {note && <SiteNote>{note}</SiteNote>}

        {known.state === "open" && (
          <section className="you-card" aria-labelledby="you-noticed">
            <div>
              <h2 className="you-card-title" id="you-noticed">
                {about.noticed}
              </h2>
              {known.remembers && known.observations.length > 0 && (
                <p className="you-card-sub">{about.noticedSub}</p>
              )}
            </div>
            {known.remembers === false && (
              <>
                <p className="you-says">{about.off}</p>
                <Link className="you-link" to="/you/settings">
                  {about.turnOn}
                </Link>
              </>
            )}
            {known.remembers === null && <p className="you-says">{drafts.notAsked}</p>}
            {known.remembers && known.observations.length === 0 && (
              <p className="you-says">{about.gettingToKnow}</p>
            )}
            {known.remembers && known.observations.length > 0 && (
              <Lines
                lines={known.observations}
                early={false}
                open={open}
                onToggle={toggle}
                onNotRight={(id) => void notRight(id)}
              />
            )}
          </section>
        )}

        {known.state === "open" && known.remembers && known.early.length > 0 && (
          <section className="you-card" aria-labelledby="you-early">
            <div>
              <h2 className="you-card-title" id="you-early">
                {drafts.earlyTitle}
              </h2>
              <p className="you-card-sub">{drafts.earlySub}</p>
            </div>
            <Lines
              lines={known.early}
              early={true}
              open={open}
              onToggle={toggle}
              onNotRight={(id) => void notRight(id)}
            />
          </section>
        )}

        {numbers && (
          <section className="you-card" aria-labelledby="you-numbers">
            <div>
              <h2 className="you-card-title" id="you-numbers">
                {drafts.numbers.title}
              </h2>
              <p className="you-card-sub">{drafts.numbers.sub}</p>
            </div>
            <p className="you-says">
              {numbers.lastWrong
                ? drafts.numbers.lastWrong
                : numbers.rightInARow > 0
                  ? drafts.numbers.right(numbers.rightInARow)
                  : drafts.numbers.none}{" "}
              {numbers.rightInARow >= numbers.goesOnAfter
                ? drafts.numbers.enough
                : drafts.numbers.toGo(numbers.goesOnAfter)}
            </p>
          </section>
        )}

        {kept &&
          (confirming ? (
            // A question asked in place, as on the desk. Escape keeps everything, like "Keep it".
            // biome-ignore lint/a11y/useSemanticElements: a fieldset would add a visible frame
            <div
              className="you-confirm"
              role="group"
              aria-labelledby="you-delete-title"
              onKeyDown={(event) => {
                if (event.key === "Escape") setConfirming(false);
              }}
            >
              <h2 className="you-confirm-title" id="you-delete-title">
                {drafts.deleteTitle}
              </h2>
              <p className="you-confirm-text">
                {drafts.deleteWhat} {deskCopy.goneForGood}
              </p>
              <div className="you-confirm-actions">
                <button
                  className="button-quiet"
                  type="button"
                  // The safe choice takes focus when the question appears.
                  ref={(button) => button?.focus()}
                  onClick={() => setConfirming(false)}
                >
                  {deskCopy.keepIt}
                </button>
                <button
                  className="button-quiet"
                  type="button"
                  disabled={busy}
                  onClick={() => void deleteAll()}
                >
                  {drafts.deleteConfirm}
                </button>
              </div>
            </div>
          ) : (
            <button className="you-delete" type="button" onClick={() => setConfirming(true)}>
              {about.deleteAll}
            </button>
          ))}
      </main>
    </div>
  );
}
